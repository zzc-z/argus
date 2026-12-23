"""agent 可调用的工具：schema 定义 + 执行分发。

工具是模型与外部世界之间唯一的接口。模型不直接发 HTTP，只能说
「我要调 tavily_search，参数是 xxx」，由本模块替它执行并把结果送回。

两条硬约束贯穿全文件：

1. **执行失败不抛异常，返回 ok=False**。tool_result 是协议的一部分，
   把错误文本喂回模型让它自己纠正（换关键词、改参数、或放弃用工具），
   比中断整个 SSE 流好得多。模型看到 is_error=True 会知道这次调用没成。
2. **结果必须裁剪**。tool_result 原样进下一轮上下文，Tavily 原始响应
   动辄上万 token，不裁剪的话几轮就能把上下文撑爆、单次请求费用失控。
"""

import asyncio
import logging
from dataclasses import dataclass, field, replace
from typing import Any, cast

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from tavily.errors import BadRequestError as TavilyBadRequestError
from tavily.errors import ForbiddenError as TavilyForbiddenError
from tavily.errors import InvalidAPIKeyError as TavilyInvalidAPIKeyError
from tavily.errors import MissingAPIKeyError as TavilyMissingAPIKeyError
from tavily.errors import TimeoutError as TavilyTimeoutError
from tavily.errors import UsageLimitExceededError as TavilyUsageLimitExceededError

from app.config import get_settings
from app.services import citation
from app.services.citation import Reference, ReferenceTable
from app.services.credentials import ResolvedCredentials, resolve_env_credentials
from app.services.embedder import EmbeddingError
from app.services.errors import Classified, classify_embedding_error, classify_tool_error
from app.services.errors_base import (
    TOOL_UNAVAILABLE,
    RetrievalNoMatchError,
)
from app.services.link_check import find_dead_links
from app.services.llm import LLMNotConfiguredError, get_tavily_client
from app.services.model_params import is_claude_model
from app.services.search import (
    RESULT_CONTENT_CHARS,
    SEARCH_MAX_RESULTS,
    SearchProviderError,
    SearchResult,
    configured_providers,
    firecrawl_search,
)
from app.services.server_search import server_search
from app.services.urls import canonicalize_url
from app.services.web_sources import (
    ToolEvidence,
    register_web_sources,
    render_web_evidence,
    web_citation_rules,
)

# ── 常量 ──────────────────────────────────────────────────────

# 搜索相关的两个常量定义在 ``services/search.py``（更底层的一方），
# 由那边 import——**不要在这里另定义一份**：两份定义值相同但会漂移
# （改一处忘了另一处，两条 provider 的截断长度就不一样了）。
#
# ``search.py`` 之所以是更底层的一方：``tools.py`` import 它
# （provider 的选择与调用都在这边），反向 import 会成环。

# 全部搜索结果的总量上限。超了追加截断标记——静默截断会让模型误以为
# 搜索只有这几条，编出「没有更多资料」的结论。
RESULT_TOTAL_CHARS = 4000

# 单条搜索结果作为「待核对证据」时的摘要长度。
#
# 比 ``RESULT_CONTENT_CHARS`` 短：核对要判断的是「这条说的是不是同一
# 件事、有没有互相矛盾」，那个判断只需要看到结论层面的内容。
EVIDENCE_EXCERPT_CHARS = 200

# 「这个 provider 真的挂了」——只有这几类该被当成「换下一个 provider」。
#
# **不捕宽异常**：我们自己的 bug（TypeError / AttributeError）冒上来时，
# 那是代码问题，不是 provider 不可用。吞掉它会让用户看到「工具
# tavily_search 内部出错…请不要重复调用它」这种指向错的说法，而真 bug
# 埋在 warning 级日志里。别的异常该冒到 ``execute_tool`` 的兜底——那儿
# 会记完整日志并按「内部错误」分类一次。
#
# Tavily SDK 的异常是**裸 Exception 子类**（不带 status_code），所以
# 按类型认而不是按状态码。
_PROVIDER_FAILURES: tuple[type[BaseException], ...] = (
    SearchProviderError,
    ConnectionError,
    TimeoutError,
    OSError,
    # **Tavily SDK 自己的错误类**。它们全是裸 ``Exception`` 子类
    # （不是 ``OSError`` 子类，也不带 ``status_code``），不列进来就捕不到
    # ——于是 Tavily 的 401（key 失效）会**直接冒到 execute_tool 的兜底**，
    # 不会退到下一个 provider：三级回退退化成一级，用户明明配了可用的
    # Firecrawl，却看到「搜索失败」。
    #
    # 捕获后由 ``classify_tool_error`` 按**类型**分档（见
    # ``errors_tavily.py``）——鉴权失败会被标成不可重试，模型知道该换 key
    # 而不是反复重试。
    TavilyInvalidAPIKeyError,
    TavilyMissingAPIKeyError,
    TavilyUsageLimitExceededError,
    TavilyForbiddenError,
    TavilyBadRequestError,
    TavilyTimeoutError,
)
"""provider 调用可能抛的异常。

``ConnectionError`` / ``TimeoutError`` / ``OSError`` 覆盖 httpx 的传输层失败
（Tavily 的裸异常类不是 ``OSError`` 子类，所以那几个是 httpx 的）。
Tavily 自己的错误类单列——它们是裸 ``Exception`` 子类，只能按类型认。
"""

# 本地检索取几条切片。必须**小于** citation.MAX_REFERENCES（20）：等于时第一次
# 调用就把表灌满，第二次调用的新切片整段被丢（检索评测 2026-12-08 实测）；
# 大于时单次检索就有一部分被静默丢弃。
LOCAL_SEARCH_TOP_K = 10

# Tavily SDK 自带的超时（只管 HTTP 连接阶段）。
TAVILY_TIMEOUT_SECONDS = 10.0

# 外层兜底。SDK 的 timeout 管不到 DNS 解析慢、建连挂起这类情况。
TAVILY_HARD_TIMEOUT_SECONDS = 15.0

logger = logging.getLogger(__name__)


# ── 数据类型 ──────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class ToolSpec:
    """一个工具的声明：模型看得见的名字/描述/入参 schema。

    刻意与执行逻辑分开——模型只需要知道「有这么个工具、参数长这样」，
    至于 Python 怎么实现，与它无关。
    """

    name: str
    description: str
    input_schema: dict[str, Any]


@dataclass(frozen=True, slots=True)
class ToolContext:
    """工具执行所需的会话级依赖。

    为什么要单独传而不是让工具自己去 ``get_session()``：那是 FastAPI 的
    依赖注入，SSE 端点里拿不到——生成器跑的时候请求已经结束，依赖的生命周期
    早就过了。连接必须由 agent 循环从网关层接进来传下去。

    ``user_id`` 不能省：本地检索必须按用户收窄，这是私域隔离的唯一防线。
    少了它，``local_search`` 会把所有人的资料混在一起返回。

    ``citations`` 由 agent 循环创建并跨整轮循环持有——每次 ``local_search``
    调用都必须共用同一个，否则正文里的 ``[1]`` 在不同段落指向不同切片。

    ``credentials`` 是这个用户的外部能力凭据（Tavily key、嵌入 key 等）。
    它必须跟着 context 走——每个用户配自己的 key，工具层不能去读全局
    配置。**必填**：缺了它，联网搜索与嵌入就会用错人的 key。
    """

    db: AsyncSession
    user_id: int
    citations: ReferenceTable
    credentials: ResolvedCredentials
    vec_engine: AsyncEngine | None = None
    """向量引擎。**只有 ``local_search`` 需要它**。

    可选的原因：联网搜索结果落成可引用来源只需要 ``db``（见
    ``app/services/web_sources.py``）。而把 ``vec_engine`` 设成必填的话，
    「没有向量引擎」会连累「联网来源不占角标号」——那两件事没关系。

    ``local_search`` 在缺它时自己报「没有检索上下文」而不是崩掉。
    """
    session_maker: async_sessionmaker[AsyncSession] | None = None
    """后台任务用的 session 工厂。

    ## 为什么公开来源要**另开一个 session**

    研究流跑 30-60 秒，而 SQLite 是默认数据库（写锁是库级的）。如果
    公开来源用主 session 落库（``flush`` 但不 ``commit``），那个写锁
    会**持有整轮研究**——期间：

    - 别的研究一 ``flush`` 就 ``database is locked``（默认超时 5 秒）
    - 用户的资料上传同样被阻塞

    实测（2026-11-08）：两个并发研究，第二个 5.3 秒后报
    ``OperationalError: database is locked``，而且它的 session 被毒化
    （SAVEPOINT 回滚救不了——那不是约束失败）。

    所以公开来源用**独立的短事务**：写完立刻 ``commit``，锁立刻释放。
    """
    space_id: int | None = None
    """限定在哪个研究空间里检索。None = 用户的全部资料。"""
    seen_web_urls: set[str] = field(default_factory=set)
    """已登记过的公开来源 URL（**归一化后**）。

    跨轮累积——同一个 URL 在多轮搜索里会被搜到多次（实测 2026-11-08：
    SEC 的 nvda-20250126 在两轮里各出现一次）。不去重的话同一篇资料
    占两个角标号，而模型会把它们当成「两个独立来源互相印证」。

    这是个**可变**的 set（虽然 dataclass 本身 frozen）——它要在多轮之间
    累积，而 ``ToolContext`` 是每次请求新建、跨轮持有的。
    """


@dataclass(frozen=True, slots=True)
class ToolOutcome:
    """一次工具执行的结果。

    ``content`` 是要喂回模型的文本（已裁剪）；``preview`` 是给前端看的
    简短摘要，几十字以内——完整内容已经在 SSE 的 delta 里流过了，
    检查器面板只需要一行说明。

    ``references`` 是本次调用产出的引用表（本地检索才有）。模型看不到这个
    字段，但 agent 循环会把它透传给前端的 ``reference`` 事件。

    ``error_code`` 是这一档的错误码（空串 = 没有）。「本地资料与问题无关」
    这一档要挂码：用户必须知道自己的私有资料被跳过了，否则他以为报告里
    没有引用是因为资料库里确实没有。模型看不到这个字段。

    ``evidence`` 是本次调用拿到的**搜索结果**（联网搜索专用）。

    它的用途是**中转**：``_format_search_results`` 把 Tavily 的原始结果
    转成这个形状，``_run_tavily_search`` 再把它们落成正经引用
    （``Source`` + ``DocumentChunk`` + 角标号）。

    落成引用之后它们就在 ``references`` 里了——``evidence`` 只是那份
    中转数据，不会再单独流向模型或 Analyst（那会造成同一条证据被算两遍：
    一遍带角标号、一遍不带）。
    """

    ok: bool
    content: str
    preview: str = ""
    references: tuple[Reference, ...] = ()
    error_code: str = ""
    evidence: tuple[ToolEvidence, ...] = ()
    """这次调用拿到的**搜索结果**（联网搜索专用）。

    它的用途是**中转**：``_format_search_results`` 把 Tavily 的原始结果
    转成这个形状，``_run_tavily_search`` 再把它们落成正经引用
    （``Source`` + ``DocumentChunk`` + 角标号）。

    落成引用之后它们就在 ``references`` 里了——``evidence`` 只是那份
    中转数据，不会再单独流向模型或 Analyst（那会造成同一条证据被算两遍：
    一遍带角标号、一遍不带）。
    """


# ── 工具 schema ───────────────────────────────────────────────

TAVILY_SEARCH_SPEC = ToolSpec(
    name="tavily_search",
    description=(
        "联网搜索。用于查找当前事件的最新信息、官方数据、技术基准等。"
        "查询越具体越好——带上公司名、时间范围、技术型号。"
        "返回的每条结果包含标题、URL、摘要和相关度。"
    ),
    input_schema={
        "type": "object",
        "properties": {
            "query": {"type": "string", "description": "搜索关键词"},
            "max_results": {
                "type": "integer",
                "description": f"返回条数，1-{SEARCH_MAX_RESULTS}，默认 3",
                "minimum": 1,
                "maximum": SEARCH_MAX_RESULTS,
            },
        },
        "required": ["query"],
    },
)

DEDUP_SPEC = ToolSpec(
    name="dedup",
    description=(
        "对已有的搜索结果按 URL 去重。同一篇文章的不同分享链接（带 utm 参数、"
        "带锚点、大小写不同）会被识别为同一条并合并，保留第一次出现的那条。"
        "多次搜索后调用它，避免把重复资料当成多份独立证据。"
    ),
    input_schema={
        "type": "object",
        "properties": {
            "urls": {
                "type": "array",
                "items": {"type": "string"},
                "description": "待去重的 URL 列表",
            },
        },
        "required": ["urls"],
    },
)

LOCAL_SEARCH_SPEC = ToolSpec(
    name="local_search",
    description=(
        "在用户上传的私有资料里检索（PDF / 网页 / Markdown / 纯文本）。"
        "问及用户自己的文档、特定公司或产品的具体数据、"
        "或联网搜不到的内容时用它。\n"
        "返回的每条素材都已编号，形如 [1] 标题（第 3 页，第 2 段），"
        "引用这些内容时必须标上对应编号。"
    ),
    input_schema={
        "type": "object",
        "properties": {
            "query": {
                "type": "string",
                "description": "检索关键词。用用户问题里的核心名词，"
                "不要把整句问题塞进来——切面太宽会召回不相关的段落。"
                "资料与问题语言不同时（如中文问题、英文资料），用资料的语言再检索一次"
                "（英文术语、原文标题）：跨语言的语义匹配很弱，只用中文常常一条都检索不到",
            },
        },
        "required": ["query"],
    },
)

ALL_TOOLS: tuple[ToolSpec, ...] = (TAVILY_SEARCH_SPEC, LOCAL_SEARCH_SPEC, DEDUP_SPEC)

# 工具名序列，:func:`available_tools` 按它决定输出顺序。
ALL_TOOLS_NAMES: tuple[str, ...] = tuple(spec.name for spec in ALL_TOOLS)


def available_tools(
    *,
    has_local: bool = True,
    credentials: ResolvedCredentials,
    web: bool = True,
) -> tuple[ToolSpec, ...]:
    """按外部依赖是否就绪过滤工具列表。

    **一个联网搜索 provider 都不可用时**摘掉 tavily_search，并让调用方
    在 system prompt 里说明「当前没有联网搜索」。这比让它撞满 MAX_TURNS
    次同样的错误优雅得多——模型看不到这个工具，就不会调它。

    ⚠️ **只要有任一 provider 可用就保留这个工具**——工具名对模型是
    一个（``tavily_search``），实际用哪个 provider 由运行时决定
    （见 ``_search_providers``）。摘掉的条件是「一个都没有」。

    ⚠️ **「模型自带搜索」也算一个可用的 provider**——复杂任务模型是
    Claude 时，有 Anthropic key 就能用（见 ``_server_search_available``）。
    漏了它，「只配了 ANTHROPIC_API_KEY」的部署就**看不到搜索工具**，
    第三级兜底成了死代码。

    ``has_local`` 为 False 时摘掉 local_search：没有数据库连接时它必然
    执行不了，而模型看不到就不会浪费一轮去调它。

    ``credentials`` 是**当前用户**的凭据——搜索 key 是按用户配的，
    判断「这个用户能不能联网搜索」就得看他的配置，不是看部署的。

    ``web`` 为 False = 用户关掉了公开网络，联网搜索一律摘掉。
    """
    names = set(ALL_TOOLS_NAMES)
    can_search = _search_providers(credentials) or _server_search_available(credentials)
    if not web or not can_search:
        names.discard(TAVILY_SEARCH_SPEC.name)
    if not has_local:
        names.discard(LOCAL_SEARCH_SPEC.name)
    by_name = {
        TAVILY_SEARCH_SPEC.name: TAVILY_SEARCH_SPEC,
        LOCAL_SEARCH_SPEC.name: LOCAL_SEARCH_SPEC,
        DEDUP_SPEC.name: DEDUP_SPEC,
    }
    # 按 ALL_TOOLS 的声明顺序返回，不按 set 的迭代顺序——set 顺序随
    # PYTHONHASHSEED 变，同一份配置两次启动给出的 tools 数组顺序不同，
    # 会让 prompt 缓存失效。
    return tuple(by_name[n] for n in ALL_TOOLS_NAMES if n in names)


def tool_schemas(tools: tuple[ToolSpec, ...]) -> list[dict[str, Any]]:
    """转成 Anthropic messages API 的 tools 参数格式。"""
    return [
        {
            "name": spec.name,
            "description": spec.description,
            "input_schema": spec.input_schema,
        }
        for spec in tools
    ]


# ── 执行分发 ──────────────────────────────────────────────────


def _validate_input(spec: ToolSpec, tool_input: dict[str, Any]) -> str | None:
    """按 ``input_schema`` 校验入参。返回错误描述；``None`` 表示通过。

    ## 为什么需要这道校验

    ``input_schema`` 原本**只是给模型看的**——它告诉模型「这个工具该
    传什么」，但运行时没人按它检查。于是模型传错参数时：

    - 少传必填参数（``query`` 写成 ``q``）→ 流到工具内部 KeyError →
      落进 ``execute_tool`` 的宽兜底 → 模型收到「内部出错，请不要
      重复调用它」
    - 发明不存在的参数 → 静默忽略

    第一种最糟：**模型被告知不要重试**，于是一次参数错误就永久丢掉
    这次检索——而模型本来只要换个参数名就能成功。

    这正是「agent 发明库里不存在的 config 选项」那类 bug 的入口。

    ## 拦什么、不拦什么

    拦：**缺必填参数**、**不存在的参数**、**核心参数的类型错**。

    不拦：**范围越界**（``max_results`` 越界由工具自己 clamp——
    模型要 100 条时夹到上限即可，报错会让这次检索白费，而它的本意
    只是「多给点」）、**可选参数的类型错**（``max_results`` 传字符串
    时工具会退回默认值，那是既有的宽容设计，不该改）。

    ## 为什么手写而不引 jsonschema

    三个工具、三种类型（string / integer / array of string）。
    引入 jsonschema 只为一个字符串类型检查和一次数组类型检查，
    换来一个额外依赖（且它的错误信息要重写成给模型看的中文，
    反而更啰嗦）。

    ## 错误文案的硬要求

    必须**告诉模型怎么改**：缺哪个参数、期望什么类型、实际能用什么。
    这正是本模块的设计前提（见模块 docstring「两条硬约束」第 1 条：
    把错误文本喂回模型让它自己纠正）。
    """
    schema = spec.input_schema
    properties: dict[str, Any] = schema.get("properties", {})
    required = schema.get("required", [])

    missing = [key for key in required if key not in tool_input]
    if missing:
        available = "、".join(sorted(properties)) or "（无）"
        return f"参数错误：缺少必填参数 {'、'.join(missing)}。可用参数：{available}。"

    unknown = [key for key in tool_input if key not in properties]
    if unknown:
        available = "、".join(sorted(properties)) or "（无）"
        return f"参数错误：不存在的参数 {'、'.join(sorted(unknown))}。可用参数：{available}。"

    # 只校验**必填参数**的类型。可选参数类型错走工具自己的宽容路径
    # （``max_results`` 传字符串时退回默认值）——那是既有的设计，
    # 在这里拦掉等于把「模型给个怪值」升级成「这次检索白费」。
    for key in required:
        value = tool_input[key]
        expected = properties.get(key, {}).get("type")
        if expected == "string" and not isinstance(value, str):
            return f"参数错误：{key} 应为字符串，实际收到 {type(value).__name__}。"
        if expected == "integer" and (not isinstance(value, int) or isinstance(value, bool)):
            return f"参数错误：{key} 应为整数，实际收到 {type(value).__name__}。"
        if expected == "array" and not isinstance(value, list):
            return f"参数错误：{key} 应为数组，实际收到 {type(value).__name__}。"
        if expected == "array":
            item_type = properties.get(key, {}).get("items", {}).get("type")
            if item_type == "string":
                bad = [i for i, item in enumerate(value) if not isinstance(item, str)]
                if bad:
                    return f"参数错误：{key} 的第 {'、'.join(str(i) for i in bad)} 项应为字符串。"

    return None


async def execute_tool(
    name: str,
    tool_input: dict[str, Any],
    context: ToolContext | None = None,
) -> ToolOutcome:
    """按名字执行工具，任何失败都转成 ok=False 的结果。

    不抛异常是刻意的：见模块 docstring 的「两条硬约束」第 1 条。
    未知工具名也要返回错误而不是 KeyError——模型偶尔会幻觉出不存在的
    工具名，让它看到明确的「没有这个工具」比崩掉整个流有用。

    ``context`` 只有 ``local_search`` 需要。缺它时返回错误而不是崩溃——
    见 :func:`_run_local_search` 的注释。

    ## 入参先按 schema 校验

    ``input_schema`` 不只是给模型看的——运行时也按它检查（见
    :func:`_validate_input`）。校验失败返回**可行动的**错误文案，
    让模型换个参数就能重试；而不是让它撞进宽兜底、收到「内部出错，
    请不要重复调用它」然后永久丢掉这次检索。
    """
    try:
        if name == TAVILY_SEARCH_SPEC.name:
            error = _validate_input(TAVILY_SEARCH_SPEC, tool_input)
            if error:
                return ToolOutcome(ok=False, content=error, preview="参数错误")
            return await _run_web_search(tool_input, context)
        if name == LOCAL_SEARCH_SPEC.name:
            error = _validate_input(LOCAL_SEARCH_SPEC, tool_input)
            if error:
                return ToolOutcome(ok=False, content=error, preview="参数错误")
            if context is None:
                return ToolOutcome(
                    ok=False,
                    content="local_search 需要检索上下文，本次调用无法执行。",
                    preview="缺少上下文",
                )
            return await _run_local_search(context, tool_input)
        if name == DEDUP_SPEC.name:
            error = _validate_input(DEDUP_SPEC, tool_input)
            if error:
                return ToolOutcome(ok=False, content=error, preview="参数错误")
            return _run_dedup(tool_input)
    except LLMNotConfiguredError as exc:
        # 走分类器而不是就地拼文案：code 与其它失败路径统一（前端按
        # code 归类），文案也带上具体缺哪个配置项。
        classified = _classify_tool_failure(name, exc)
        return ToolOutcome(
            ok=False,
            content=classified.message,
            preview=classified.preview,
            error_code=classified.code,
        )
    except TimeoutError:
        logger.warning("工具 %s 执行超时，重试可能仍失败但值得一试", name)
        return ToolOutcome(
            ok=False,
            content=f"工具 {name} 执行超时（{TAVILY_HARD_TIMEOUT_SECONDS:.0f}秒）。请调整参数后重试。",
            preview="执行超时",
        )
    except Exception as exc:
        # 宽兜底，但**不把异常文本喂给模型**。原始异常（AttributeError、
        # TypeError 这类）会进下一轮上下文，模型很可能在正文里原样复述
        # 「Invalid IPv6 URL」这类内部细节；更糟的是它会当成参数问题
        # 去改 query、重试到耗尽轮数上限，而真正的原因是我们自己的 bug。
        #
        # 分档：网络类异常值得重试，其余一律让模型直接用已有信息作答。
        # 真实原因只进日志。
        #
        # 但「分档」不能只有「网络类 / 非网络类」两档——嵌入服务欠费
        # 属于 BadRequestError（不是网络类），报成「工具内部错误」会让
        # 用户以为是自己传的资料有问题，而真因是账户欠费。分类见
        # ``errors.classify_tool_error``。
        classified = _classify_tool_failure(name, exc)
        logger.warning(
            "工具 %s 执行失败（%s，可重试=%s）",
            name,
            classified.code,
            classified.retryable,
            exc_info=exc,
        )
        return ToolOutcome(
            ok=False,
            content=classified.message,
            preview=classified.preview,
        )

    return ToolOutcome(
        ok=False,
        content=f"不存在名为 {name} 的工具。可用工具：{', '.join(s.name for s in ALL_TOOLS)}。",
        preview="未知工具",
    )


def _classify_tool_failure(name: str, exc: BaseException) -> Classified:
    """把工具异常分类成一条具体的错误。

    ``local_search`` 走嵌入服务，失败原因与 Tavily 完全不同——嵌入服务
    欠费要报「欠费」，不能报成「外部服务不可用」。所以按工具名分派到
    对应的分类器。

    参数顺序反了（把异常当工具名传）要当场报错：照着错位的参数继续走，
    只会得到一个看不懂的 AttributeError。
    """
    if not isinstance(exc, BaseException):
        raise TypeError(f"exc 必须是异常，收到 {type(exc).__name__}")
    if name == LOCAL_SEARCH_SPEC.name and isinstance(exc, EmbeddingError):
        return classify_embedding_error(exc)
    return classify_tool_error(exc, name)


# ── 联网搜索实现 ──────────────────────────────────────────────


async def _search_with(
    provider: str,
    query: str,
    max_results: int,
    credentials: ResolvedCredentials,
) -> ToolOutcome:
    """调一个具体的搜索 provider。

    Tavily 与 Firecrawl 的**结果形状不同**，但产出统一成
    ``ToolOutcome``（含 ``evidence``）——落库与渲染的下游不关心
    是哪个 provider 搜的。

    ## Tavily 走原来的路

    Tavily 的原始响应有自己的格式（``results[]`` 带 ``content``），
    ``_format_search_results`` 负责裁剪与渲染。这里**保持原样**——
    配了 Tavily 的用户行为必须完全不变。

    ## Firecrawl 的结果另有渲染

    Firecrawl 的结果已经被 ``services/search.py`` 归一成了
    ``SearchResult``，渲染走 ``_format_normalized_results``。

    两种渲染的**编号写法刻意不同**：

    - Tavily 路径：结果用「结果 N.」编号——因为 Tavily 的原始序号
      与角标编号是两套编号，容易让模型写错角标（见该函数的注释）。
    - Firecrawl 路径：结果**不带编号**，因为登记成功后紧跟着渲染
      带角标的证据块（``render_web_evidence``），编号由引用表给出。
      渲染两遍会让模型看到两套编号。
    """
    if provider == "tavily":
        client = get_tavily_client(credentials)
        raw = await asyncio.wait_for(
            _search(client, query, max_results),
            timeout=TAVILY_HARD_TIMEOUT_SECONDS,
        )
        data = cast("dict[str, Any]", raw)
        found = cast("list[dict[str, Any]]", data.get("results") or [])
        dead = await find_dead_links(str(item.get("url") or "") for item in found)
        live = [item for item in found if str(item.get("url") or "") not in dead]
        outcome = _format_search_results({**data, "results": live}, max_results)
        return _note_dead_links(outcome, live=len(live), dead=len(found) - len(live))

    if provider == "firecrawl":
        result = await firecrawl_search(query, max_results, credentials)
        return await _format_live_results(result.results)

    if provider == "server":
        # 模型自带搜索：结果**只有标题与链接，没有正文**。
        # 落库后 critic 校验的素材比 Tavily 的摘要还薄——这是它排在
        # 最后的原因之一（见 ``services/server_search.py``）。
        settings = get_settings()
        results = await server_search(
            query,
            credentials,
            model=settings.search_model,
        )
        return await _format_live_results(results)

    raise SearchProviderError(f"未知的搜索 provider：{provider}")


async def _format_live_results(results: tuple[SearchResult, ...]) -> ToolOutcome:
    """剔除已失效的链接，再渲染归一化的搜索结果。"""
    dead = await find_dead_links(item.url for item in results)
    live = tuple(item for item in results if item.url not in dead)
    outcome = _format_normalized_results(live)
    return _note_dead_links(outcome, live=len(live), dead=len(results) - len(live))


def _note_dead_links(outcome: ToolOutcome, *, live: int, dead: int) -> ToolOutcome:
    """把剔除了几条失效链接写进结果。"""
    if not dead:
        return outcome
    if not live:
        # 搜到了但都打不开 ≠ 没搜到：说成后者，模型会下「没有相关资料」的结论。
        return replace(
            outcome,
            content=f"搜到 {dead} 条结果，但页面都已失效（404 / 410），不能引用。请换个关键词再搜。",
            preview=f"{dead} 条结果的链接都已失效",
        )
    return replace(outcome, preview=f"{outcome.preview}，剔除失效链接 {dead} 条")


def _format_normalized_results(results: tuple[SearchResult, ...]) -> ToolOutcome:
    """把归一化的搜索结果渲染成模型能读的紧凑文本。

    与 ``_format_search_results`` 的差别：

    - **不带编号**（「结果 N.」）——登记成功后紧跟着渲染带角标的
      证据块（``render_web_evidence``），角标编号由引用表给出。
      这里再编一套编号，模型会看到两套编号而写错角标。
    - 同样有字符预算与截断标记——静默截断会让模型误判「就这么多资料」。
    """
    if not results:
        return ToolOutcome(ok=True, content="没有搜到相关结果。", preview="0 条结果")

    lines: list[str] = []
    total = 0
    over_budget = 0
    for item in results:
        block = f"{item.title}\nURL: {item.url}\n{item.body}"
        if total + len(block) > RESULT_TOTAL_CHARS:
            over_budget = len(results) - len(lines)
            break
        lines.append(block)
        total += len(block)

    text = "\n\n".join(lines)
    if over_budget > 0:
        text += f"\n\n（内容超长，另有 {over_budget} 条未显示）"

    found = len(lines)
    # 证据取的是**实际进了 content 的那几条**——被字符预算丢掉的内容
    # 模型都没看到，拿去核对就是核对模型没读过的东西。
    evidence = tuple(
        ToolEvidence(
            title=item.title,
            excerpt=item.excerpt[:EVIDENCE_EXCERPT_CHARS],
            content=item.body[:RESULT_CONTENT_CHARS],
            url=item.url,
        )
        for item in results[:found]
    )
    return ToolOutcome(
        ok=True,
        content=text,
        preview=f"共 {found} 条结果" + (f"，超长丢弃 {over_budget} 条" if over_budget else ""),
        evidence=evidence,
    )


def _search_providers(credentials: ResolvedCredentials) -> tuple[str, ...]:
    """这个用户可用的搜索 provider，**按尝试顺序**排好。

    Tavily 优先——它是**现有实现**，配了它的用户行为完全不变。

    ## Tavily 的判据是「取得到 client」而不是「key 字段有值」

    这是**沿用既有约定**：``available_tools`` 判断「要不要把
    ``tavily_search`` 放进工具列表」时，用的也是「client 取得到取不到」
    （``get_tavily_client`` 在 key 缺失时抛 ``LLMNotConfiguredError``）。

    两处必须用**同一个判据**——否则会出现「工具在列表里但调不了」
    或「工具不在列表里却配了 key」。直接看 ``credentials.tavily_api_key``
    会与既有行为分叉（测试打桩换掉的是 ``get_tavily_client``，
    那把假 key 在凭据里根本不存在）。

    ⚠️ **这里必须用本模块的 ``get_tavily_client``**——它是既有的
    打桩点（``monkeypatch.setattr(tools_module, "get_tavily_client", ...)``）。
    """
    providers: list[str] = []
    try:
        get_tavily_client(credentials)
    except LLMNotConfiguredError:
        pass
    else:
        providers.append("tavily")
    providers.extend(configured_providers(credentials))
    if _server_search_available(credentials):
        # 「模型自带搜索」**放在最后**——它是兜底，前两个都不可用时才走。
        #
        # ⚠️ 它必须**出现在这个列表里**：``available_tools`` 用它决定要不要
        # 把搜索工具放进模型的 tools 列表。漏了它，「只配了 ANTHROPIC_API_KEY」
        # 的部署就看不到搜索工具，兜底成了死代码。
        providers.append("server")
    return tuple(providers)


def _server_search_available(credentials: ResolvedCredentials) -> bool:
    """「模型自带搜索」能不能用。

    要两个条件：有 Anthropic key，**并且复杂任务模型是 Claude**。

    看复杂任务模型，是因为它说明用户填的地址背后是哪家：填了 ``glm-5.3``
    这类名字，地址多半是别家的兼容接口，不认识 ``search_model`` 这个
    Claude 型号，每次搜索都会白发一次请求。

    **也不是所有 Claude 型号都支持服务端搜索**：2026-11-29 实测（中转站
    d.llmapi.pro），``claude-sonnet-5`` ✅ 8 条结果，
    ``claude-haiku-5-5`` 与 ``claude-opus-5-5`` ❌ 0 条——而且**失败是静默的**
    （HTTP 200、不抛异常、响应里没有结果块）。

    所以这里只分「是不是 Claude」，**不细分型号**——型号的限制由
    ``config.py`` 的 ``search_model`` 兜住（固定成实测可用的型号）。
    """
    return bool(credentials.anthropic_api_key) and is_claude_model(
        credentials.anthropic_complex_model
    )


def _max_results_of(tool_input: dict[str, Any]) -> int:
    """从入参取条数，夹在 1..``SEARCH_MAX_RESULTS``。

    **类型错不报错**——模型传了字符串就退回默认 3。那是既有的宽容
    设计（见 ``_validate_input`` 的说明：范围越界由工具自己夹，
    可选参数类型错退回默认值）。
    """
    raw_max = tool_input.get("max_results", 3)
    try:
        return max(1, min(int(raw_max), SEARCH_MAX_RESULTS))
    except (TypeError, ValueError):
        return 3


async def _try_providers(
    providers: tuple[str, ...],
    query: str,
    max_results: int,
    credentials: ResolvedCredentials,
) -> ToolOutcome:
    """依次尝试各 provider，返回第一个成功的结果。

    **一个 provider 失败就退到下一个**，不直接报错——用户配了两个
    key，其中一个过期了，另一个还能用。

    但失败要记日志：静默换 provider 会让人以为「key 没问题」。

    全部失败时给一条 actionable 的文案（按 provider 的异常类型分类，
    让模型知道是「限流，等会儿再试」还是「key 无效，别再试了」）。

    ## 「模型自带搜索」是最后一级兜底

    它不需要 key，所以**任何时候都能试**。但它是**额外的模型调用**
    （一次独立的请求），比前两个贵——所以只有前两个都不可用时才走它。

    它排在最后还有一个原因：它的结果**只有标题与链接，没有正文**
    （见 ``services/server_search.py``），落库后给 critic 校验的素材
    比 Tavily 的摘要还薄。质量上它是最差的一档。
    """
    last_error: BaseException | None = None
    # **最后一个错误**与**它的 provider 名**——成对记。
    last_provider: str | None = None
    # **第一个「不可重试」的错误**——那是要人动手的（换 key、改配置）。
    # 优先报它，别被后面 provider 的可重试错误（网络抖动）盖掉。
    #
    # 早先只记 ``last_error``（最后一个），于是 Firecrawl 401（key 无效）
    # 被后面的超时盖掉，报成「稍后重试」——模型于是反复重试烧光轮次。
    unretryable_error: BaseException | None = None
    # 上面那个错误对应的 provider 名。
    unretryable_provider: str | None = None
    if not query.strip():
        # 空查询直接停——**不调任何 provider**（那是一次白烧的钱）。
        #
        # 这里返回「参数错」，而「provider 不可用」的优先级更高，
        # 由调用方决定先报哪个（见 ``_run_web_search`` 的说明）。
        #
        # ⚠️ **要 strip**——全是空格的查询也是空查询。直接判
        # ``not query`` 的话，``"   "`` 是真值，会真的发一次请求。
        return ToolOutcome(ok=False, content="搜索关键词不能为空。", preview="参数错误")

    for provider in providers:
        try:
            outcome = await _search_with(provider, query, max_results, credentials)
        except _PROVIDER_FAILURES as exc:
            # **只捕「provider 真的挂了」那几类**：
            # 本项目的 provider 异常 + Tavily SDK 的传输异常。
            #
            # 别的异常（我们自己的 bug、TypeError、AttributeError）
            # **不**在这里吞掉——它们该冒到 ``execute_tool`` 的兜底里，
            # 那儿会记完整日志并按「内部错误」分类。吞掉的话，用户会
            # 看到「工具 tavily_search 内部出错」这种指向错的说法，
            # 而真 bug 埋在 warning 级日志里。
            last_error = exc
            last_provider = provider
            if unretryable_error is None and not _is_retryable(exc):
                unretryable_error = exc
                unretryable_provider = provider
            logger.warning(
                "搜索 provider %s 失败，尝试下一个：%s",
                provider,
                type(exc).__name__,
                exc_info=True,
            )
            continue
        if outcome.ok:
            return outcome
        # provider 返回了 ok=False —— 记下它的名字，与错误一起。
        last_error = SearchProviderError(outcome.content)
        last_provider = provider

    # 所有 provider 都失败——报**最有诊断价值**的那个。
    #
    # 不可重试的（鉴权失败、限流、端点过期）优先：那是要人动手的，
    # 报成「稍后重试」会让模型反复重试、烧光轮次上限。
    # 全都可重试时，报最后一个（离用户最近的那个 provider 的失败）。
    #
    # ⚠️ **provider 名字必须与被报出的错误配对**——两个错误各记各的
    # provider。早期版本只记一个 ``failed_provider``，于是「先失败的是
    # Firecrawl（可重试）、后失败的是 server」时报的是 server 的错、
    # 却说「失败的是 firecrawl 这一路」——把模型指向错的 provider。
    error: BaseException | None
    failed: str | None
    if unretryable_error is not None:
        error = unretryable_error
        failed = unretryable_provider
    else:
        error = last_error
        failed = last_provider
    if error is not None:
        classified = classify_tool_error(error, TAVILY_SEARCH_SPEC.name)
        # **文案里带上实际失败的 provider**。
        #
        # 工具名对模型是 ``tavily_search``（那是它的契约，改名会破坏
        # prompt 缓存与工具调用），但**实际跑的可能不是 Tavily**——
        # 配了 Firecrawl 时就是它。文案只说「工具 tavily_search 鉴权失败」
        # 会让人以为 Tavily 坏了，而 Tavily 根本没配。
        if failed and failed != TAVILY_SEARCH_SPEC.name:
            content = f"{classified.message}（失败的是 {failed} 这一路）"
        else:
            content = classified.message
        return ToolOutcome(
            ok=False,
            content=content,
            preview=classified.preview,
            error_code=classified.code,
        )
    return ToolOutcome(
        ok=False,
        content="联网搜索服务暂时不可用，请稍后重试。",
        preview="搜索服务不可用",
        error_code=TOOL_UNAVAILABLE,
    )


def _missing_search_key(credentials: ResolvedCredentials) -> str:
    """报错时点名**真正缺的那个** key。

    早先写的是「Tavily 没配就说 Tavily，否则说 Firecrawl」——但这条
    分支只在「一个 provider 都没配」时才走到，所以 Firecrawl 那半
    永远是死代码：用户明明配了 Firecrawl（只是那行解不开密钥），却
    被告知去配 TAVILY_API_KEY——把人引到错的方向。

    所以改成**看两个都缺不缺**：

    - 只缺 Tavily → 说 Tavily
    - 只缺 Firecrawl → 说 Firecrawl
    - 两个都缺 → 说两个
    """
    missing = [
        name
        for name, present in (
            ("TAVILY_API_KEY", bool(credentials.tavily_api_key)),
            ("FIRECRAWL_API_KEY", bool(credentials.firecrawl_api_key)),
        )
        if not present
    ]
    return " / ".join(missing) if missing else "TAVILY_API_KEY / FIRECRAWL_API_KEY"


def _is_retryable(exc: BaseException) -> bool:
    """这个错误值不值得重试。

    不可重试的 = 要人动手的（key 无效、限流、端点过期）——重试一万次
    也是同样的错，报「请稍后重试」会让模型白烧轮次。
    """
    return classify_tool_error(exc, TAVILY_SEARCH_SPEC.name).retryable


async def _run_web_search(
    tool_input: dict[str, Any],
    context: ToolContext | None = None,
) -> ToolOutcome:
    """联网搜索。**按配置的 provider 依次尝试**。

    ## provider 的选择

    Tavily → Firecrawl → （都没有时）模型自带搜索。

    Tavily 优先是因为它是**现有实现**——配了它的用户行为完全不变
    （角标编号、落库、引用全照旧）。Firecrawl 是新增能力。

    「模型自带搜索」不在这里——它是 Anthropic 服务端工具，结果内联
    在响应里，不走 tool_result 通道。兜底逻辑在 ``agent.py`` 里。

    ## 凭据从哪来

    有 context 时用**这个用户**的凭据——搜索 key 是按用户配的。
    没有 context 时用部署默认的（那时没有「这个用户」可言）。
    """
    credentials = context.credentials if context is not None else resolve_env_credentials()

    query = str(tool_input.get("query", "")).strip()
    providers = _search_providers(credentials)
    outcome = await _try_providers(providers, query, _max_results_of(tool_input), credentials)
    if not outcome.ok:
        # **参数错优先于「未配置」**。
        #
        # 「关键词不能为空」是模型**自己能修**的（换个参数重试），
        # 「未配置 X_API_KEY」是**人要动手**的（去设置页配 key）。
        # 模型看到「未配置」会以为问题在 key 上，改参数重试十次还是
        # 同样的错——真正能修的那条反而被埋掉了。
        #
        # 所以先报参数错。
        if not query.strip():
            return ToolOutcome(ok=False, content="搜索关键词不能为空。", preview="参数错误")
        # 一个 provider 都没配 → 报「未配置」，让用户知道该去配哪个 key。
        #
        # **抛出去让分类器处理**，不要自己拼文案——「未配置」这一档的
        # code 与文案在 ``errors.py`` 里是统一口径，自己写一遍会与它
        # 漂移（而且要写清缺哪个 key）。
        #
        # ⚠️ 这个判断放在**兜底之后**：模型自带搜索不需要任何 key，
        # 它正是「一个外部 provider 都没配」时的那条路。先抛异常的话，
        # 兜底永远走不到——而那正是它存在的理由。
        if not providers:
            raise LLMNotConfiguredError(
                f"{_missing_search_key(credentials)} 未配置，无法调用该能力"
            )
        return outcome

    if context is None or not outcome.evidence:
        return outcome

    return await _register_and_render(outcome, context)


async def _register_and_render(outcome: ToolOutcome, context: ToolContext) -> ToolOutcome:
    """把搜索结果落成可引用来源，再重新渲染成带角标的证据块。

    ## 落成可引用来源

    失败不阻断——搜索结果本身仍是有效证据。

    ## 重新渲染

    原先 Tavily 的结果用它自己的 ``[1] [2]`` 序号，与角标编号是两套
    编号——模型在正文里写 ``[3]`` 时可能指 Tavily 的第 3 条，而引用表
    里的 3 号是用户资料的某个切片。角标指错，且没有任何报错。
    **用实际登记成功的那些条目渲染**——编号直接取引用表里的值。

    早先渲染的是全量 ``outcome.evidence``、编号从 ``references[0].n``
    起算：登记时跳过的条目（去重命中、摘要空白、表满）造成整体错位，
    模型写 ``[3]`` 而引用表里 3 号是另一条——角标指错。
    """
    try:
        entries = await register_web_sources(
            context.db,
            context.user_id,
            context.citations,
            outcome.evidence,
            seen_urls=context.seen_web_urls,
            # **必须传**——公开来源要用独立 session 落库（见
            # ``ToolContext.session_maker`` 的说明）。漏传的话生产会走
            # SAVEPOINT 路径，而那条路径在 pysqlite 下
            # 「RELEASE SAVEPOINT == COMMIT」，会**偷偷提交主 session 的
            # 事务**，破坏主循环的事务边界。
            session_maker=context.session_maker,
        )
        references = [reference for _n, _item, reference in entries]
    except Exception:
        logger.warning("公开来源登记失败，本次不产生角标", exc_info=True)
        return outcome

    if not references:
        return outcome

    blocks = render_web_evidence(entries)
    rules = web_citation_rules(entries[0][0], entries[-1][0])
    # **表满了要告诉模型**。
    #
    # 引用表封顶 ``MAX_REFERENCES``（20）。超出的搜索结果没有编号——
    # 而模型看到的证据块里没有它们，它却已经付了这次调用的钱。不说
    # 的话，模型会以为「就这些资料」，在结论里下「没有更多数据」的判断。
    saturated = citation.render_saturated_notice(context.citations.dropped)
    content = "\n\n".join(part for part in (blocks, rules, saturated) if part)
    # **发全量引用表**，不是本次新增的那些。
    #
    # 前端是**整体替换**（``h.setCitations(event.references)``）。发增量
    # 的话，前一次 local_search 的引用会被这次的结果覆盖掉——正文里
    # ``[1]``（本地资料）变成裸字符，点不动。
    #
    # 实测：一轮里先 local_search 再 tavily_search，前端最终只剩
    # tavily 那一条，1、2 号全没了。而这正是本次改动鼓励的组合。
    return replace(
        outcome,
        content=content,
        references=tuple(context.citations.all),
    )


async def _search(client: Any, query: str, max_results: int) -> Any:
    """真正发请求的一层——单独拆出来是为了让 wait_for 能整体包住。"""
    return await client.search(
        query=query,
        max_results=max_results,
        search_depth="basic",
        include_answer=False,
        include_raw_content=False,
        timeout=TAVILY_TIMEOUT_SECONDS,
    )


def _format_search_results(data: dict[str, Any], requested: int) -> ToolOutcome:
    """把 Tavily 响应压成带总量上限的紧凑文本。

    单条超长先截到 ``RESULT_CONTENT_CHARS``，总量再截到
    ``RESULT_TOTAL_CHARS``。两截都要留标记——静默截断会让模型误判
    「就这么多资料」。
    """
    results = cast(list[dict[str, Any]], data.get("results") or [])
    if not results:
        return ToolOutcome(ok=True, content="没有搜到相关结果。", preview="0 条结果")

    candidates = results[:requested]
    lines: list[str] = []
    total = 0
    # 因字符预算没塞进去的条数。idx 是 1-based，在 idx 处 break 时
    # 实际保留了 idx-1 条，丢弃数是 len(candidates) - (idx - 1)。
    over_budget = 0

    for idx, item in enumerate(candidates, start=1):
        title = str(item.get("title") or "（无标题）")
        url = str(item.get("url") or "")
        content = str(item.get("content") or "")
        if len(content) > RESULT_CONTENT_CHARS:
            content = content[:RESULT_CONTENT_CHARS] + "…（本条已截断）"

        # **不用方括号编号**。
        #
        # 方括号是角标的语法（``[1]`` = 引用表里的第 1 条）。用方括号
        # 编号却不在引用表里，模型会在正文里写 ``[1]``，而引用表里
        # 没有 1 号——角标指错，且没有任何报错。
        #
        # 没有 context 时（无 db 的路径）搜索结果进不了引用表，所以用
        # 「结果 N」这种不会与角标混淆的写法。
        block = f"结果 {idx}. {title}\nURL: {url}\n{content}"
        if total + len(block) > RESULT_TOTAL_CHARS:
            over_budget = len(candidates) - (idx - 1)
            break

        lines.append(block)
        total += len(block)

    text = "\n\n".join(lines)
    # 两种截断分开报：按 max_results 裁掉的，和因字符预算放不下的。
    # 混成一句「另有 N 条未显示」会让模型去找本来就没请求的资料。
    notes: list[str] = []
    dropped_by_request = len(results) - len(candidates)
    if dropped_by_request > 0:
        notes.append(f"（结果已按 max_results={requested} 裁掉另外 {dropped_by_request} 条）")
    if over_budget > 0:
        notes.append(f"（内容超长，另有 {over_budget} 条未显示）")
    if notes:
        text += "\n\n" + "".join(notes)

    found = len(lines)
    # 同时产出**待核对证据**——给 Analyst 节点用。
    #
    # 证据取的是**实际进了 content 的那几条**（``candidates[:found]``），
    # 不是全部 results：被字符预算丢掉的内容模型都没看到，拿去核对
    # 就是核对模型没读过的东西。
    #
    # excerpt 用未截断的 content（按 EVIDENCE 的上限再截一次）——
    # content 里那份已经按 RESULT_CONTENT_CHARS 截过了，正好是核对
    # 需要的粒度。
    evidence = tuple(
        ToolEvidence(
            title=str(item.get("title") or "（无标题）"),
            excerpt=str(item.get("content") or "")[:EVIDENCE_EXCERPT_CHARS],
            # 完整内容——给落库与 critic 校验用（见 ToolEvidence 的说明）。
            content=str(item.get("content") or "")[:RESULT_CONTENT_CHARS],
            url=str(item.get("url") or ""),
        )
        for item in candidates[:found]
    )

    return ToolOutcome(
        ok=True,
        content=text,
        preview=f"共 {found} 条结果"
        + (f"，超长丢弃 {over_budget} 条" if over_budget else "")
        + (f"，按上限裁掉 {dropped_by_request} 条" if dropped_by_request else ""),
        evidence=evidence,
    )


# ── local_search 实现 ─────────────────────────────────────────


async def _run_local_search(context: ToolContext, tool_input: dict[str, Any]) -> ToolOutcome:
    """在用户私有资料里做混合检索，把命中切片压成带编号的素材块。

    编号走 ``context.citations``——整轮循环共用同一个表，所以第二次调用
    拿到的是续编的号，不会覆盖第一次的号。
    """
    from app.services import retriever  # 顶层 import 会成环：retriever → citation

    query = str(tool_input.get("query", "")).strip()
    if not query:
        return ToolOutcome(ok=False, content="检索关键词不能为空。", preview="参数错误")

    # 没有向量引擎 → 本地检索跑不了。
    #
    # 它与「联网来源能不能占角标号」无关（那个只要 db），所以这里是
    # **局部**降级，不是整个 context 都不给。
    if context.vec_engine is None:
        return ToolOutcome(
            ok=False,
            content="本地检索不可用（没有向量索引），请改用联网搜索。",
            preview="缺少检索上下文",
        )

    # 查询向量**在这里算一次**，两处复用：
    # 1. 传给 retrieve（它内部不再重复算）
    # 2. 判断「语义相关性判断能不能跑」
    # 之前这两处各算一次 = 两次调嵌入服务——慢，且嵌入服务欠费时
    # 整次 local_search 直接失败（用户看到「接口报错、没有内容」）。
    query_vector = await retriever.query_vector_for(query, context.credentials)
    results = await retriever.retrieve(
        context.db,
        context.vec_engine,
        query,
        user_id=context.user_id,
        credentials=context.credentials,
        limit=LOCAL_SEARCH_TOP_K,
        query_vector=query_vector,
        query_vector_given=True,
        space_id=context.space_id,
    )
    if not results:
        # 明确说「没有」而不是返回空串：模型看到空 tool_result 会以为
        # 工具坏了，转而去编造或反复重试。
        return await _empty_retrieval_outcome(context, query, query_vector)

    pairs = context.citations.register(results)
    rules = citation.citation_rules(context.citations)
    # 引用表满了、这批新切片全被丢弃时，证据块是空的——必须明说，
    # 否则模型收到「编号 [1] 到 [10]」却零条证据，会拿编号编内容。
    saturated = citation.render_saturated_notice(context.citations.dropped)
    evidence = citation.render_evidence(pairs)
    if saturated and not evidence:
        evidence = saturated
    # 没配嵌入 key 时相关性下限**根本没跑**，这批命中只是字面匹配——
    # 要告诉模型「这些是关键词命中，没做语义相关性判断」，否则它会把
    # 字面沾边的切片当成「检索到的相关证据」。
    unchecked = ""
    if not retriever.semantic_filter_active(query_vector):
        unchecked = (
            "（注意：本次只做了关键词匹配，没有做语义相关性判断——"
            "下面这些素材与问题的关联度未经确认，请自行判断是否采信。）"
        )
    parts = [part for part in (evidence, unchecked, rules) if part]
    return ToolOutcome(
        ok=True,
        content="\n\n".join(parts),
        preview=f"命中 {len(results)} 条本地资料",
        references=tuple(context.citations.all),
    )


async def _empty_retrieval_outcome(
    context: ToolContext, query: str, query_vector: list[float] | None = None
) -> ToolOutcome:
    """0 条命中时的三种结局，文案不一样。

    - **资料库里压根没有相关内容** → 现有文案，模型如实说明即可
    - **有资料但与问题无关，被相关性下限过滤掉了** → 新文案，要明确告诉
      模型这些资料与问题无关、不要拿它们当证据；并挂上错误码——用户必须
      知道自己的私有资料被跳过了，否则他以为报告里没有引用是因为资料库里
      确实没有
    - **相关性根本没被评估过**（没配嵌入 key，或资料刚上传、索引还没建好）
      → **不能**说「资料与问题无关」：用户的资料可能高度相关，只是此刻
      还无法判断。那是事实性错误陈述，模型会照着对用户说。

    三种都是 ``ok=True``：检索本身没失败，模型应该继续用联网搜索作答。
    """
    from app.services import retriever  # 顶层 import 会成环：retriever → citation

    # 向量引擎在 ``_run_local_search`` 开头已经验过不为 None——到这里
    # 必然有值。断言而不是静默兜底：真缺了就是 bug，应该响。
    assert context.vec_engine is not None

    reason = await retriever.explain_no_result(
        context.db,
        context.vec_engine,
        query,
        context.user_id,
        context.credentials,
        query_vector=query_vector,
        query_vector_given=query_vector is not None,
        space_id=context.space_id,
    )
    if reason is retriever.NoResultReason.NO_MATERIAL:
        scope = "用户的资料库" if context.space_id is None else "用户限定的研究空间"
        return ToolOutcome(
            ok=True,
            content=f"{scope}里没有检索到相关内容。请如实说明资料中没有，不要凭猜测补充数字。",
            preview="0 条命中",
        )
    if reason is retriever.NoResultReason.NOT_EVALUATED:
        # 索引还没建好 / 无法评估相关性——只说「没法评估」，不许说「不相关」。
        return ToolOutcome(
            ok=True,
            content="无法评估用户的私有资料与这个问题是否相关（资料索引尚未就绪，"
            "或语义检索未启用）。请不要断言资料与问题无关——只说本次回答没有"
            "使用私有资料，并在有联网结果时正常作答。",
            preview="0 条命中 · 相关性未评估",
        )
    classified = _classify_tool_failure(LOCAL_SEARCH_SPEC.name, RetrievalNoMatchError(query))
    return ToolOutcome(
        ok=True,
        content=classified.message,
        preview=f"0 条命中 · {classified.preview}（{classified.code}）",
        error_code=classified.code,
    )


# ── dedup 实现 ────────────────────────────────────────────────


def _run_dedup(tool_input: dict[str, Any]) -> ToolOutcome:
    """按规范化 URL 去重，保序返回。

    存在的意义不只是省 token：模型看到同一篇文章出现三次会当成三份
    独立证据，得出「多方证实」的错误结论。给模型一个显式的去重动作，
    比指望它自己看穿更可靠。
    """
    raw_urls = tool_input.get("urls")
    if not isinstance(raw_urls, list):
        return ToolOutcome(ok=False, content="urls 必须是数组。", preview="参数错误")

    seen: set[str] = set()
    kept: list[str] = []
    skipped = 0
    for raw in raw_urls:
        # 只收真正的字符串。str(None) 得到 "None"、str(123) 得到 "123"，
        # 混进结果会被模型当成合法链接继续用——比漏掉几条结果更糟。
        if not isinstance(raw, str):
            skipped += 1
            continue
        url = raw.strip()
        if not url:
            skipped += 1
            continue
        try:
            canonical = canonicalize_url(url)
        except ValueError:
            # urlsplit 对全角斜杠等 NFKC 异常字符直接抛 ValueError。
            # 一条坏 URL 不该让整批好 URL 的去重结果消失——dedup 的作用
            # 是清理证据，坏数据跳过即可。
            skipped += 1
            continue
        if canonical in seen:
            continue
        seen.add(canonical)
        kept.append(url)

    dropped = len(raw_urls) - len(kept) - skipped
    lines = "\n".join(kept) if kept else "（全部 URL 去重后为空）"
    note = f"（另有 {skipped} 条不是合法 URL 已忽略）" if skipped else ""
    return ToolOutcome(
        ok=True,
        content=lines + note,
        preview=f"保留 {len(kept)} 条，去掉重复 {dropped} 条"
        + (f"，忽略 {skipped} 条" if skipped else ""),
    )
