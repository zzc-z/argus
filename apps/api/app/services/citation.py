"""Citation Builder：把检索结果变成模型可引用的证据块 + 前端可点的引用表。

对应 prd/rag-pipeline.md §9。输入是 :func:`app.services.retriever.retrieve`
返回的 ``Retrieved`` 列表，输出两样东西：

1. :class:`ReferenceTable` —— 编号分配器，编号 → chunk_id/source_id/page
   的映射，前端点 ``[n]`` 靠它跳回原文
2. :func:`render_evidence` / :func:`citation_rules` —— 喂进 prompt 的
   编号证据块与写作规则，让模型用 ``[n]`` 引用

## 为什么编号必须由这里统一生成

让模型自己编号必然出错：同一段素材它可能在第一处写 ``[1]``、第二处写
``[3]``（第二段其实是第 3 块），也可能漏引。更糟的是它会给没给过的素材
编一个 ``[9]``。所以编号由本模块按检索排名分配，写进 prompt 时逐块标注
「这是第 n 块」，模型只是**引用**既有编号，不分配。

引用号从 1 起：0 容易被「``[0]`` = 未标注」的直觉误读，也与
rag-pipeline §9.1 的示例不一致。

## 引用表里为什么不放正文

前端要展示原文时自己调 ``GET /sources/{id}/chunks``。这里只放定位信息
（哪份资料、第几片、第几页）。放全文会让 SSE 帧膨胀——一次 8 条引用 ×
500 字 ≈ 4KB，仅为了跳转让前端多收一遍全文。
``excerpt`` 是例外：120 字前缀，供角标 tooltip 直接显示，省一次请求。
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass

from app.services import grouping
from app.services.retriever import Retrieved

# 喂给模型的单块正文上限。切片按 512 字切，但个别解析器吐的长句可能
# 超长，不截会让单块吃掉大量上下文预算。
CHUNK_CONTENT_CHARS = 800

# 引用表里 excerpt 的长度。
EXCERPT_CHARS = 120

# 引用表最多编多少个号。
#
# 不封顶会怎样：MAX_TURNS=6 × LOCAL_SEARCH_TOP_K=12 → 最多约 72 条。
# 每条往 ``reference`` 帧与 ``citation_rules`` 里各占一份，而
# ``citation_rules`` 的上界是累积总数——模型会被告知「编号 [1] 到 [72]」，
# 那个跨度它根本记不住，反而更容易编错号。
#
# 为什么是 20（2026-12-08 从 10 调上来）：上限必须**大于**单次检索条数
# （``tools.LOCAL_SEARCH_TOP_K`` = 10）。等于时第一次检索就把表占满，研究分几次
# 检索时（先搜一份资料、再搜另一份），后面检索到的全被丢弃——检索评测里
# 34 条关键事实有 3 条丢在这一层。20 = 两次满额检索；Anthropic 的 Contextual
# Retrieval 实测也是给模型 top-20 切片优于 top-10 / top-5。
MAX_REFERENCES = 20


@dataclass(frozen=True, slots=True)
class Reference:
    """一条引用。``n`` 与 prompt 里的 ``[n]`` 一一对应。

    ## 字段名对齐前端既有契约

    前端的引用类型在 ``apps/web/lib/api/sse.ts`` 的 ``ReferenceV``，
    与本 dataclass 一一对应（``n`` / ``chunk_id`` / ``source_id`` /
    ``chunk_index`` / ``page`` / ``title`` / ``excerpt`` / ``recall``）。

    两边字段名保持一致，省掉前端一层转换——而转换迟早会漏。

    ``chunk_id`` / ``page`` 前端都在用：点角标后调
    ``GET /sources/{id}/chunks`` 要用 ``chunk_id`` 定位，``page`` 用来决定
    显示「第 N 页」。
    """

    n: int
    """引用编号。正文里的 ``[n]``。"""
    chunk_id: int
    source_id: int
    chunk_index: int
    page: int | None
    title: str
    excerpt: str
    recall: str
    """召回来源："向量+BM25" / "向量" / "BM25"。前端用它标注引用强度。"""
    version_label: str = ""
    """版本标记，如「第 2 版」。空串 = 无版本概念（不参与分组）。

    **默认空串**：公开来源（``web_sources``）与单份资料没有版本概念，
    显式构造 ``Reference`` 的地方不必关心这个字段。
    """

    def to_citation(self, *, url: str = "", date: str = "") -> dict[str, object]:
        """转成前端 ``Citation`` 形状的字典，随 ``reference`` 事件下发。

        ## 为什么 ``url`` / ``date`` 是参数而不是从 ``Source`` 取

        前端 ``Citation`` 把这两个字段声明为必填，但本地资料是**上传的文件**
        ——它没有 URL 也没有发表日期。``Source`` 上只有 ``created_at``
        （用户什么时候传的），拿它当发表日期是骗用户。

        所以默认给空串：前端只用来显示（``buildCitationPayload`` 渲染成
        ``canonical_url`` / ``publication_date``），空串不崩，而编一个日期
        会误导人判断资料时效。

        网页资料（走 URL 建源那条路）可以传真值——调用方从
        ``Source.url`` 取即可。

        ## 为什么同时给两套命名

        ``n``/``title`` 是后端内部与 prompt 的约定，``id``/``sourceTitle``
        是前端契约。两套都发是为了让后端日志与前端调试时看到的字段名一致，
        排查「角标指错」这类问题时能对得上号。
        """
        return {
            "n": self.n,
            "id": self.n,
            "chunk_id": self.chunk_id,
            "source_id": self.source_id,
            "chunk_index": self.chunk_index,
            "page": self.page,
            "title": self.title,
            "sourceTitle": self.title,
            "url": url,
            "date": date,
            "excerpt": self.excerpt,
            "recall": self.recall,
            "version_label": self.version_label,
        }


class ReferenceTable:
    """一次研究请求内的编号分配器，跨多次 ``local_search`` 调用保持稳定。

    ## 为什么编号必须全局稳定

    模型完全可能连续调两次 ``local_search``（「先查财务数据，再查产品
    规格」）。如果每次调用都从 1 开始编，模型在正文第一段写的 ``[1]``
    指向财务数据、在第三段写的 ``[1]`` 却指向产品规格——同一份引用表
    对应两个完全不同的 chunk。用户点角标跳到的原文是错的，而且**没有任何
    报错**：正文里的 ``[1]`` 一直是合法的字符串。

    所以编号器按 chunk_id 记账：已发过号的复用，新切片才取下一个号。
    去重也顺带解决了——同一个切片被两轮检索召回时不会占两个号。

    这个类**不是线程安全的**，但也不需要安全：一次 SSE 流内是单协程顺序
    执行的，且每个请求有自己的实例（由 agent 循环持有，不放模块级全局——
    并发请求会互相串号）。
    """

    def __init__(self) -> None:
        # chunk_id → 引用号。dict 而非 set：要反查编号。
        self._numbers: dict[int, int] = {}
        # 引用号 → 引用。all 靠它按编号升序输出。
        self._references: dict[int, Reference] = {}
        self._dropped = 0
        # 已经登记的**公开来源**条数。见 :meth:`web_slots_left`。
        self._web_count = 0

    def register(self, results: Sequence[Retrieved]) -> list[tuple[Reference, Retrieved]]:
        """给一批检索结果分配编号，返回「(引用, 检索结果)」对。

        返回对而不是光引用，是因为 :func:`render_evidence` 还要拿
        ``Retrieved`` 里的完整正文（``Reference.excerpt`` 只截 120 字）。
        光返回引用的话，重复切片会让引用列表变短，与结果列表错位。

        已编过号的切片复用原号，不新增条目——所以返回长度可能小于
        ``len(results)``。

        ## 满表之后的行为

        到 ``MAX_REFERENCES`` 为止不再发新号，超出的切片**不进证据块**。
        静默丢弃是有意的：表满说明这次研究已经取了足够多的素材，再塞
        只会稀释模型注意力。但要让模型知道「还有更多没给」——否则它会
        以为资料就这些，在结论里下「没有更多数据」的判断。
        """
        pairs: list[tuple[Reference, Retrieved]] = []
        dropped = 0
        for hit in results:
            if self._numbers.get(hit.chunk.id) is None and self._is_full():
                dropped += 1
                continue
            pairs.append((self._lookup(hit), hit))
        if dropped:
            self._dropped += dropped
        return pairs

    @property
    def dropped(self) -> int:
        """因引用表已满而没进证据块的切片总数。"""
        return self._dropped

    def count_dropped(self) -> None:
        """记一条「因引用表已满而没进表」的。

        与 :meth:`add` 的丢弃计数合并成同一个数——用户看到的
        「还有 N 条没展示」应该是同一个口径。
        """
        self._dropped += 1

    def add(self, reference: Reference) -> bool:
        """登记一条**已在表外**造好的引用。返回是否登记成功。

        ## 为什么要这个方法

        :meth:`register` 走的是「检索结果 → 编号」的路径，它要求每条
        都带一个 ``Retrieved``（含完整的 chunk 与 source 对象）。

        公开来源不走检索——它是自己造出来的 ``Source`` + ``DocumentChunk``。
        但它**必须占一个角标号**：正文里的 ``[n]`` 要唯一，公开来源与
        用户资料共用同一个编号空间。

        两条路径共用一个编号表，正是「角标唯一」的保证。

        ## 表满时怎么办

        返回 False，不登记——与 :meth:`register` 的丢弃语义一致。
        调用方要把这件事告诉模型（见 ``render_saturated_notice``）。
        """
        if reference.chunk_id in self._numbers:
            # 同一个切片重复登记：复用原号，不新增。
            return False
        if self._is_full():
            self._dropped += 1
            return False
        self._numbers[reference.chunk_id] = reference.n
        self._references[reference.n] = reference
        return True

    def web_slots_left(self) -> int:
        """公开来源（联网结果）还能占几个位置。

        ## 为什么要有这个限制

        2026-12-08 实测：Q6（跨文档 + 跨语言）那份报告引用的 14 个切片
        里 **9 个来自联网**，用户本地那份论文（151 片）**一片没引**。

        查下来：agent 先联网检索（占了 9 个位置）、再检索本地资料时，
        引用表已经满了（``MAX_REFERENCES = 20``），本地切片被**丢弃**。
        而 agent 的本地检索**确实召回了那 10 条论文切片**——召回到了，
        却因为「位置先到先得」被挤掉了。

        公开来源与用户资料抢同一个编号空间（角标要唯一），但**优先级不该
        一样**：用户自己的资料是这轮研究的主题，联网结果是为它补充的。
        所以给公开来源留一半的位置，本地资料至少有一半的名额可用。

        「至少」而不是「必须」：用户资料先占满时，公开来源照样能进来
        （那张表是共享的，不能因为限了联网就让联网完全不能用）。
        """
        return max(0, MAX_REFERENCES // 2 - self._web_count)

    def register_web(self, reference: Reference) -> bool:
        """登记一条公开来源（联网结果）。

        与 :meth:`add` 的区别：**受 :meth:`web_slots_left` 限制**。
        公开来源占满了自己的那一份名额后就不再进表——给用户自己的资料
        留位置。

        返回 False 表示没登记（表满或联网名额用完）。调用方要处理：
        联网来源不登记意味着那些行不该写库（见
        ``app/services/web_sources.py`` 的同类检查）。
        """
        if reference.chunk_id in self._numbers:
            return False
        if self._is_full():
            self._dropped += 1
            return False
        if self.web_slots_left() <= 0:
            self._dropped += 1
            return False
        self._web_count += 1
        return self.add(reference)

    def is_full(self) -> bool:
        """引用表是否已满。

        公开来源在**写库之前**要问它——表满时若先写 source/chunk 行，
        那两行就成了孤儿：有行、没编号、用户点不到，还进了概览的计数
        （CR 实测，2026-11-08）。
        """
        return len(self._references) >= MAX_REFERENCES

    def _is_full(self) -> bool:
        return len(self._references) >= MAX_REFERENCES

    @property
    def all(self) -> list[Reference]:
        """全量引用表，按编号升序。给前端的 ``reference`` 事件用。"""
        return [self._references[n] for n in sorted(self._references)]

    def _lookup(self, hit: Retrieved) -> Reference:
        chunk_id = hit.chunk.id
        existing = self._numbers.get(chunk_id)
        if existing is not None:
            return self._references[existing]

        ref = self._make(len(self._references) + 1, hit)
        self._numbers[chunk_id] = ref.n
        self._references[ref.n] = ref
        return ref

    @staticmethod
    def _make(n: int, hit: Retrieved) -> Reference:
        chunk = hit.chunk
        source = hit.source
        return Reference(
            n=n,
            chunk_id=chunk.id,
            source_id=source.id,
            chunk_index=chunk.chunk_index,
            page=chunk.page,
            title=source.title,
            excerpt=_excerpt(chunk.content),
            recall=_recall_label(hit),
            version_label=grouping.version_label(source.group_id, source.version_no),
        )


def render_evidence(pairs: Sequence[tuple[Reference, Retrieved]]) -> str:
    """渲染喂给 prompt 的编号证据块。

    每块固定「``[n]`` 标题（第 3 页，第 2 段）\\n<正文>」两行。
    出处里带页码与切片序号——模型据此判断「这个数字是第几页的数据」，
    写出来的话才有可核查的出处。

    没有证据时返回空字符串而不是提示文案：调用方靠「是否为空」判断
    该不该告诉模型「你没有资料可用」。
    """
    blocks = [
        f"[{ref.n}] {ref.title}{_version_suffix(ref)}{_location_suffix(ref)}\n"
        f"{_clip(hit.chunk.content)}"
        for ref, hit in pairs
    ]
    return "\n\n".join(blocks)


def render_saturated_notice(dropped: int) -> str:
    """引用表已满、这批新切片全被丢弃时的说明。

    ## 为什么需要它

    引用表封顶 :data:`MAX_REFERENCES` 后，超出的切片**不进证据块**。
    如果这次的证据块正好是空的（表在上一轮就满了），模型收到的就是
    「你有一批证据，编号 [1] 到 [10]」+ **零条证据**——它会以为
    工具坏了，或者更糟：拿编号编造内容。

    所以证据块为空且确实有切片被丢弃时，给一句明说：这一批因为引用表
    满了放不下，之前的证据仍在编号 [1]~[N] 里，请用那些编号。
    """
    if dropped <= 0:
        return ""
    # **说明是累计数**——``table.dropped`` 跨轮累加，每轮都会加。
    # 写成「本批」会让模型以为这一批就有这么多。
    return (
        f"（另有 {dropped} 条素材因引用表已满未展示（累计）；"
        "此前已收录的证据仍按原编号可用，请只引用那些编号。）"
    )


def citation_rules(table: ReferenceTable) -> str:
    """写进 tool_result 的引用规则。

    用 ``table.all`` 的长度算上界——模型可能在第三轮才第一次用工具，
    拿「本轮新编的号」当上界会漏掉前面几轮已有的编号。

    必须显式给出「只能引用出现过的编号」这条约束——模型的默认倾向是
    按自己的话写，看到数字就顺手标一个。少了这段，编造引用率会明显上升。
    """
    upper = len(table.all)
    if upper == 0:
        return ""
    overflow = ""
    if table.dropped:
        overflow = (
            f"\n- 资料里还有 {table.dropped} 条相关内容没有展示，不要据此认为资料库只有上面这些。"
        )
    return (
        f"你有一批证据，编号 [1] 到 [{upper}]，每条已标注标题与页码。"
        f"证据可能来自用户私有资料，也可能来自联网搜索（标题里标了"
        f"「（公开来源）」）——两类都是合法引用。\n"
        f"写作规则：\n"
        f"- 凡是基于这批证据的陈述，必须在句末标上对应编号，如 [1] 或 [1][2]。\n"
        f"- 只能引用 [1]~[{upper}]，**严禁编造不存在的编号**。\n"
        f"- 证据里没有的数字不要写，宁可说「资料未提供」。\n"
        f"- 证据与你的既有知识冲突时，以证据为准。"
        f"{overflow}"
    )


def _location_suffix(ref: Reference) -> str:
    """出处的括号部分。有页码写页码，段序号总是写。"""
    if ref.page is not None:
        return f"（第 {ref.page} 页，第 {ref.chunk_index + 1} 段）"
    return f"（第 {ref.chunk_index + 1} 段）"


def _version_suffix(ref: Reference) -> str:
    """版本标记的括号部分。无版本概念时返回空串。

    模型要能分辨**同名资料的不同版本**——两份都叫「简历.pdf」时，
    只看标题分不出证据来自哪一版，模型会把两版的内容混着编。
    """
    if not ref.version_label:
        return ""
    return f"（{ref.version_label}）"


def _clip(content: str) -> str:
    return (
        content
        if len(content) <= CHUNK_CONTENT_CHARS
        else content[:CHUNK_CONTENT_CHARS] + "…（已截断）"
    )


def _excerpt(content: str) -> str:
    if len(content) <= EXCERPT_CHARS:
        return content
    return content[:EXCERPT_CHARS] + "…"


def _recall_label(hit: Retrieved) -> str:
    """两路都命中说明证据强，前端可以给更高的置信样式。"""
    if hit.vector_rank is not None and hit.bm25_rank is not None:
        return "向量+BM25"
    return "向量" if hit.vector_rank is not None else "BM25"


# ── 抽取报告里带角标的句子 ──────────────────────────────────

# 行内角标 [1] / [1,2] / [1][2]。
#
# `\d{1,3}` 而非 `\d+`：引用表编号是「每个请求独立从 1 起」的自增序号，
# 实际不会超过三位数。用 `\d+` 会把 "[2024] 年的报告" 里的年份当成编号
# 2024——那是个没人引用的编号，会让校验报告里凭空多一条「引用缺失」。

_FOOTNOTE_RE = re.compile(r"\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]")

# 一句话：句子主体 +（可选）「句末标点 + 收尾的粗体/引号/括号 + 紧跟的角标」。
#
# 模型的中文习惯是**句号后接角标**（「……很长。[1]」「**结论。**[3]」）。
# 按句号直接切会把 [1] 归给**下一句**，段末时句子只剩「[1]」——校验拿错
# 句子判，误报存疑（2026-12-09 第二轮：302 个角标里 22 个是这种写法）。
#
# 句末后面**没有**角标时不吞标点，句子与旧切法一致（「A 成立[1]。」→「A 成立[1]」）。
_SENTENCE_RE = re.compile(
    r"[^。！？\n]+"
    r"(?:[。！？]+(?:\*\*|[”’」』）)])*(?:\s*\[\d{1,3}(?:\s*,\s*\d{1,3})*\])+)?"
)


def _sentences(text: str) -> list[str]:
    """按句切分，句号后紧跟的角标归前一句。"""
    return [m.group().strip() for m in _SENTENCE_RE.finditer(text) if m.group().strip()]


def extract_cited_sentences(text: str) -> dict[int, list[str]]:
    """按引用编号收集带角标的句子。

    返回 ``{引用编号: [句子, ...]}``。同一句里带多个角标时，它会同时
    出现在每个编号下——**这句话确实同时引用了多条资料**，两两都要校验。
    """
    result: dict[int, list[str]] = {}
    for sentence in _sentences(text):
        for group in _FOOTNOTE_RE.findall(sentence):
            for raw in group.split(","):
                number = int(raw.strip())
                result.setdefault(number, []).append(sentence)
    return result


def sentence_spans(text: str) -> list[tuple[int, int]]:
    """每一句在正文里的位置 ``(start, end)``。与 :func:`extract_cited_sentences` 同一套切法。"""
    return [m.span() for m in _SENTENCE_RE.finditer(text) if m.group().strip()]


def remove_markers(sentence: str, drop: set[tuple[int, int]]) -> str:
    """去掉一句话里指定的角标出现。

    ``drop`` 里是 ``(编号, 这一句里第几次出现)``。``[1,2]`` 去掉 2 剩 ``[1]``；
    整组都去掉就连方括号一起删。
    """
    seen: dict[int, int] = {}

    def _rewrite(match: re.Match[str]) -> str:
        kept: list[str] = []
        for raw in match.group(1).split(","):
            number = int(raw.strip())
            k = seen.get(number, 0)
            seen[number] = k + 1
            if (number, k) not in drop:
                kept.append(str(number))
        return f"[{','.join(kept)}]" if kept else ""

    return _FOOTNOTE_RE.sub(_rewrite, sentence)


def extract_footnote_numbers(sentence: str) -> list[int]:
    """抽出**一句话**里带的角标编号。

    :func:`extract_cited_sentences` 给的是「编号 → 句子」的映射，方向相反；
    这里要的是「这句话引用了哪几条」。数字一致性检查拿这句话引用的
    **全部**原文来比对——只用其中一条会把另一条原文提供的数字误判成编造。
    """
    numbers: list[int] = []
    for group in _FOOTNOTE_RE.findall(sentence):
        for raw in group.split(","):
            numbers.append(int(raw.strip()))
    return numbers


def count_citation_markers(text: str) -> dict[int, int]:
    """数每个 ``[n]`` 角标在正文里出现了几次。

    ## 为什么落盘要这个，而不是数 ``collected_refs``

    ``local_search`` 每轮返回的是**全量引用表快照**（``tools.py`` 的
    ``references=tuple(context.citations.all)``），不是本轮新增的那几条。
    而 ``agent.py`` 直接把它 extend 进 ``collected_refs``，于是同一个
    chunk 会在每一轮都出现一次——按 refs 长度累加得到的是「这个切片在
    几轮工具结果里出现过」，与「正文引用了它几次」毫无关系。

    复用 :func:`extract_cited_sentences` 的同一套正则，避免两处规则漂移。
    """
    counts: dict[int, int] = {}
    for sentence in _sentences(text):
        for group in _FOOTNOTE_RE.findall(sentence):
            for raw in group.split(","):
                counts[int(raw.strip())] = counts.get(int(raw.strip()), 0) + 1
    return counts
