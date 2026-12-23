# 任意模型支持：第一期开发计划

> 2026-12-21 定稿，用户当天说「允许开工」，**已开工**，做到哪一段看 §8。许可范围见 §9，每段做完仍要等用户说继续。
> 分工：主会话写公用部分、派任务、跑命令、查 diff；子代理（Sonnet）按 §5 的任务书改代码，**一次只派一个**。
> 额度先保证用户的另一个项目，开发只用剩下的（§3）。
> 文中行号对应 master `c8feba3`；代码动过之后先按函数名找，再信行号。

## 0. 新会话怎么接手

1. 看 §8 进度表找到下一段，用 `git log --oneline -5` 和 `git status` 核对表里写的是不是真的。
2. 按 §3 查额度，不够就停下来告诉用户。
3. 每段开一个新会话。把 §5 的「通用条款 + 这一段的任务书」整段发给子代理，不让它重新调研。
4. 子代理交付后，主会话跑 §6 的命令、读一遍 diff、把代码改坏一次确认测试会红，再提交，然后更新 §8。
5. 每段结束向用户报告「完成 / 验证 / 剩余」，等用户说继续。

## 1. 目标和范围

**目标**：用户在设置页填「地址 + 自己的 key + 一个模型名」，就能用非 Claude 的模型跑完一次研究，
问题拆解和引用校验都在。

**做法**：用各家的 Anthropic 兼容接口（`/v1/messages`），只改请求参数和配置解析。
不加新协议、不改数据库、不加依赖。

**不做**：

- 直连 OpenAI、Gemini、xAI 官方接口。那是第二期，有需求才做；第一期里这些模型走 OpenRouter。
- LiteLLM。2026 年 [3 月](https://docs.litellm.ai/blog/security-update-march-2026)和
  [10 月](https://docs.litellm.ai/blog/security-incident-oct-21-2026)两次被投毒。
- 用户改嵌入模型、模型能力库、价格表、每次研究单独选模型、多套配置并存。

**验收**：

1. 填地址、key、一个模型名，能跑完一次研究，拆解和校验都没有被跳过。
2. 模型名写错时，测试连接和研究都直接说是模型名或地址不对。
3. 全用 Claude 的用户，发出去的请求一个字段都不变。
4. 共享 key 不会发到用户填的地址；客户端不跟随重定向。两条都有自动化测试。

## 2. 已经查清的事实（不用再查）

### 2.1 为什么现在跑不了

- 主循环每次都带 `thinking: adaptive` 和 `effort: medium`（`agent_turn.py:380-381`）。
  按官方文档，百炼的 glm-5.3 不收 `adaptive`，Kimi 不收 `medium`，都会报 400。
- 用户只填 key 和地址时，三个模型名仍是 `claude-*`；部署层的备用模型和角色模型也会混进来
  （`credentials.py:675`、`:921-922`）。
- 地址结尾带 `/v1` 会拼成 `/v1/v1/messages`（实测）。各家文档常把带 `/v1` 的地址写给别的接口用，很容易填错。
- 没配 Tavily / Firecrawl 时，每次搜索会拿 `claude-sonnet-5` 向用户填的地址发内置搜索请求（`tools.py:722`）。

### 2.2 现在的报错（2026-12-21 实测，进程内假端点 + 真实代码）

| 上游返回 | 用户看到的 | 标成可重试 |
|---|---|---|
| 404（JSON 或网页） | `llm_unavailable`「模型服务暂时不可用，请稍后重试」 | 是 |
| 402 余额不足 | 同上 | 是 |
| 422 参数不合法 | 同上 | 是 |
| 429 + 余额不足 | `llm_rate_limited`「模型服务限流，请稍后重试」 | 是 |
| 400 参数不接受 | `llm_bad_request`「……请检查问题描述后重试」 | 否 |
| 200 但返回网页 | `internal_error`「……请联系管理员」 | — |

- 两个 SDK 默认都会跟随 307 跳到 `169.254.169.254`，Anthropic SDK 还带着 `x-api-key`。
- 关掉跳转后，307 变成 `APIStatusError(307)`，只发 1 次请求，不会碰到跳转目标。
- 在 HTTP 客户端的 response hook 里抛异常，SDK 会包成 `APIConnectionError`，原异常在 `__cause__` 上，
  并且按 `MODEL_MAX_RETRIES = 2` 一共发 3 次。

### 2.3 各家接口（来自官方文档，2026-12-21 查；**没有用真 key 实测**）

| 服务商 | 地址 | 要注意的 | 模型名示例 |
|---|---|---|---|
| Anthropic | 留空 | 保持现状 | `claude-sonnet-5`、`claude-haiku-5-5` |
| [DeepSeek](https://api-docs.deepseek.com/guides/anthropic_api) | `https://api.deepseek.com/anthropic` | `medium` 当 `high` 处理；不认识的模型名报 400 | `deepseek-v4-pro`、`deepseek-flash` |
| [Kimi](https://platform.kimi.com/docs/api/messages) | `https://api.moonshot.cn/anthropic` | effort 只有 low / high / max，默认 max | `kimi-k3.1-pro` |
| [智谱](https://docs.bigmodel.cn/cn/guide/develop/claude/introduction) | `https://open.bigmodel.cn/api/anthropic` | [glm-5.3 的 effort](https://docs.bigmodel.cn/cn/guide/capabilities/thinking) 只收 low / high / max；订过 GLM Coding Plan 的账号暂时不能用 | `glm-5.3` |
| [百炼](https://help.aliyun.com/zh/model-studio/anthropic-api-messages) | `https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/apps/anthropic` | glm-5.3 只收 low / high / max；地址里的 `{WorkspaceId}` 要用户换掉 | `glm-5.3` |
| [MiniMax](https://platform.minimaxi.com/docs/api-reference/text-anthropic-api) | `https://api.minimaxi.com/anthropic` | 思考算在 `max_tokens` 里；历史消息要原样回传 | `MiniMax-M4` |
| [OpenRouter](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) | `https://openrouter.ai/api`（不带 `/v1`） | 思考参数对各家推理模型都有效 | `z-ai/glm-5.3` |

`low` 和 `high` 是各家都收的两档，`medium` 不通用，所以 §4.1 只用这两档。

## 3. 额度

用户的另一个项目平均每天用掉约 11% 的周额度（2026-12-12 至 12-21 的平均，按 API 价折算，和套餐真实计法可能有出入）。
它优先，开发按下面的线停：

1. **每周**：已用百分比到「100 − 剩余天数 × 11」就停。例：离重置还有 5 天，线在 45%。
2. **每个 5 小时窗口**：开发最多用到 50%，另一半留着。
3. 用户要用另一个项目时，让正在跑的子代理收尾、验证、提交，然后停。
4. 每天 11% 这个数，每周按上一周的实际用量更新。

查额度用 `mcp__ccd_session_mgmt__get_usage`。开始一段之前、派子代理之前各查一次，用量记进 §8。

估算：第一期约改 2,900 行（估计值）。照 2026-11-26 至 12-09 在本仓库的开发记录折算，合计约占周额度的 13–38%。

## 4. 先定死的规则和接口

### 4.1 参数规则：新文件 `apps/api/app/services/model_params.py`

主会话在段 1 开头写好，别处只引用。它**不能 import `app` 里的其它模块**：`llm.py` 已经在 import `credentials.py`，
规则放在这两个文件里会循环引用。

```python
def is_claude_model(model: str) -> bool:
    """名字里含 claude 就算（不分大小写），OpenRouter 的 anthropic/claude-* 也算。"""

def main_turn_params(model: str) -> dict[str, Any]:
    """主循环一轮。Claude：现在的 thinking + effort medium；其它：只有 output_config.effort = high。"""

def short_call_params(model: str, max_tokens: int) -> dict[str, Any]:
    """拆解、核对、校验、改写。Claude：只有 max_tokens，原样；
    其它：max_tokens 不低于 8000，加 output_config.effort = low。"""
```

- 非 Claude 一律**不发 `thinking` 键**，连 `disabled` 也不发。
- 抬高到 8000 是因为多数家把思考算在 `max_tokens` 里，2048 会被思考吃光、正文为空。
- `THINKING_EFFORT` 从 `agent_turn.py:60` 挪进来，`agent_turn.py` 改成 import。`agent.py:60`、`:132` 在转出它，名字不能丢。

### 4.2 模型名归属

看**复杂任务模型来自哪一层**。来自用户行或共享默认行、并且不是 Claude 时：

- 简单任务模型、引用核对模型没填，就用同一层的复杂任务模型。用户自己填过的仍然优先。
- 部署层的备用模型（`ANTHROPIC_FALLBACK_MODELS`）和按角色覆盖（`ANTHROPIC_ANALYST_MODEL` 等）都不用。

其它情况（是 Claude，或者来自环境变量）一切照旧。

### 4.3 地址

模型地址去掉结尾的 `/v1`、`/v1/messages`。**嵌入地址不能动**，它本来就要带 `/v1`。
key 与地址成对解析的规则（`credentials.py:403` 的 `_pair`）不动。

### 4.4 错误码

2026-12-22 按 9 家官方文档重新归类（用户定「按 12 类改」），取代原来只加两个错误码的方案。
类别、文案、厂商码的真源是 `app/services/errors_llm.py`，这里只列对照。

| 类别 | 错误码 | 可重试 |
|---|---|---|
| API key 无效 | `llm_auth_failed` | 否 |
| 账户余额或额度用完（欠费、套餐到期） | `llm_quota_exhausted` | 否 |
| 用量已到上限（等重置或调高上限） | `llm_usage_limit`（新） | 否 |
| 请求太频繁 | `llm_rate_limited` | 是 |
| 模型繁忙 | `llm_overloaded` | 是 |
| 找不到这个模型 | `llm_model_not_found`（新） | 否 |
| 没有开通这个模型 | `llm_permission_denied` | 否 |
| 内容被安全策略拦截 | `llm_content_filtered` | 否 |
| 内容太长 | `llm_input_too_long`（新） | 否 |
| 模型不接受这次请求（参数不支持） | `llm_bad_request` | 否 |
| 模型服务出错 / 响应超时 | `llm_server_error` / `llm_timeout` | 是 |
| 模型服务地址不对（跳转、返回网页） | `llm_endpoint_invalid`（新） | 否 |
| 认不出来 | `llm_unavailable`「未识别的错误」 | 是 |

- **判断顺序**：厂商错误码 → 明确的说法（如「余额不足」）→ 状态码。只看状态码会报错方向：
  欠费在 DeepSeek 是 402，智谱、Kimi 是 429，百炼是 400。
- 429 里只有 `quota` 字样时仍按「请求太频繁」：百炼用这个词说每分钟限流，别家用它说额度用完。
- 页面显示标题、该怎么办、状态码和厂商错误码。上游原文只进日志。
- 200 但 JSON 格式不对的情况不处理，没有遇到过的场景。

### 4.5 测试连接

`POST /api/v1/settings/credentials/test`，没有请求体，测的是**已保存**的配置。

```json
{
  "request_url": "https://api.deepseek.com/anthropic/v1/messages",
  "results": [
    {"role": "complex", "model": "…", "ok": true, "supports_tools": true, "latency_ms": 1234, "error_code": null, "message": null}
  ]
}
```

- 每个**不同的**模型名一行，`role` 按 complex、default、critic 的顺序取第一个用到它的。
- complex 跑两轮：第一轮给一个测试工具要求它调用，第二轮把结果传回去要求回一句话。复用 `_run_turn`（`agent_turn.py:139`）。
  其余模型各发一次短请求，`supports_tools` 给 `null`。
- 用户没有自己的 key：直接 400「先填自己的 API 密钥并保存，再测试连接」，**一个请求都不发**。
- 同一用户同时只跑一个，第二次给 409。整体 90 秒封顶，没跑完的记 `llm_timeout`。
- 模型调用失败不算接口失败：仍返回 200，错误写在对应那一行。

## 5. 分段和任务书

| 段 | 内容 | 子代理 | 安排 |
|---|---|---|---|
| 1 | 公用参数文件、四处模型调用 | A | 2026-12-26 额度重置前 |
| 2 | 模型名和地址解析，做完用户用真 key 试跑 | B | 重置前 |
| 3 | 报错提示、关掉自动重定向 | C | 重置前，额度不够就顺延 |
| 4 | 测试连接接口 | D | 重置后 |
| 5 | 设置页 | E | 重置后 |
| 6 | 全量测试、脚本参数、锁依赖版本、文档 | 不派 | 重置后 |
| 7 | 代码审查和修复 | 按结果定 | 重置后，挑另一个项目不用的窗口 |

每段结束时仓库都能正常用，随时可以停。

### 通用条款（每份任务书都要带上）

- `model: sonnet`。只用 Read / Edit / Write / Grep / Glob，**不用 Bash**：auto mode 下后台子代理一跑命令就被终止
  （2026-11-21 实测 6 次，之后没有重测）。要跑的命令写在交付里，由主会话代跑。
- 只改名单里的文件。不跑 git。不新增依赖。
- **不改、不删既有断言**，只加新用例。既有用例和新规则冲突时停下来报告。
- 大文件只读任务书点名的函数，不整份读。
- 拿不准、或发现任务书写错了，停下来报告，不要猜。
- 交付时写明：改了哪些文件；哪些没核实；要主会话跑哪些命令。
- 测试红了，用 SendMessage 让**同一个**子代理接着改，不重新派。

### 段 1：请求参数（子代理 A）

**主会话先做**：写 `model_params.py` 和 `tests/test_model_params.py`。

**A 只能改**：`app/services/` 的 `agent_turn.py`、`stages.py`、`faithfulness.py`、`doubt_fix.py`；
`tests/` 的 `test_turn_request.py`、`test_stages.py`、`test_faithfulness_judge.py`、`test_doubt_fix.py`。

**改法**：

1. `agent_turn.py:334` `_build_turn_request`：`:380-381` 两行换成 `main_turn_params(model)` 的结果。
2. `agent_turn.py:195-199`：换备用模型时，用**新模型的参数重新拼请求**，不能只改 `model` 字段；
   旧的 `thinking`、`output_config` 不能残留。不要原地改字典。
3. `stages.py:421` `_call_structured`：请求挪进循环里按候选模型拼，参数来自
   `short_call_params(candidate, MAX_STAGE_TOKENS)`。
4. `faithfulness.py:443` 那一行**原样保留**（见 §7 第 1 条），在它后面用 `short_call_params(model, max_tokens)`；
   `:482` 截断提示里打印的上限改成实际发出去的值。
5. `doubt_fix.py:186`：`max_tokens` 改成 `short_call_params(model, _REWRITE_MAX_TOKENS)`。

**要写的测试**（四处调用各来一组）：

- 非 Claude 名：请求里没有 `thinking` 这个键；主循环 effort 是 `high`，其余三处是 `low`，上限不低于 8000。
- Claude 名：参数部分和改动前**整体相等**。只断言「有 thinking」抓不到多发了字段。
- 换备用模型：主模型是 Claude、备用不是，断流后第二次请求没有 `thinking`；反过来，第二次请求有。

### 段 2：模型名和地址解析（子代理 B）

**B 只能改**：`app/services/credentials.py`、`tests/test_credentials_resolution.py`。

**改法**：

1. 新增一个只给模型地址用的归一函数：先走 `_normalize_base_url`（`credentials.py:194`），再去掉结尾的 `/v1/messages` 或 `/v1`。
   只用在 `credentials.py:660` 和 `:804` 两处。`:664`、`:813`、`:901` 是嵌入和 Firecrawl，不动。
2. `_resolve_models`（`credentials.py:675`）按 §4.2 改。
3. `_build` 里 `credentials.py:921-922`：满足 §4.2 条件时，备用模型给空元组，角色模型不读环境变量覆盖。

**要写的测试**：

- 用户只填 key、地址和 `glm-5.3`，同时环境里配着备用模型和 analyst 覆盖：三个模型名、每个 `model_for(role)` 都是 `glm-5.3`，
  备用模型为空。**整份结果里不出现 `claude`。**
- 用户另外填了简单任务模型：拆解用它，引用核对仍跟复杂任务模型。
- 用户填的是 `claude-opus-5-5`：环境里的备用模型和角色覆盖照旧生效（防止改过头）。
- 共享默认行填非 Claude、用户什么都没填：同样不混入部署层的名字。
- 模型地址：`…/v1`、`…/v1/`、`…/v1/messages` 都归一；嵌入地址带 `/v1` 的保持不变。

**主会话自己做**：

- `tools.py:722` `_server_search_available` 和 `dashboard.py:196` 的 `server_ok`，都加上「复杂任务模型是 Claude」这个条件，
  连同两处说明「不按模型名」的注释一起改。
- `conftest.py` 默认把 `_server_search_available` 换成不可用，新用例要用真函数。

**段末试跑**（用户自己做，会花用户在模型服务商那边的钱）：用户在设置页填 key，跑一次研究。主会话不碰 key，只看结果：
报告写完没有、拆解和校验有没有被跳过、花了多久。**质量不行就停在这里**，后面几段不做。

### 段 3：报错和重定向（子代理 C）

> **2026-12-22 已做完**（主会话直接做的，错误码按新的 §4.4，下面的改法以代码为准）。
> 没动的：`errors.py`、`errors_tavily.py`、`search.py`、`tools.py`、`embedder.py` 里还有几句提示
> 写着 Tavily / Firecrawl / 嵌入的环境变量名，不在本段范围内。

**主会话先做**（C 依赖这个异常类）：

1. `llm.py:252` 旁边加 `ModelEndpointError(RuntimeError)`。
2. `llm.py:282` 的客户端传 `http_client`：`follow_redirects=False`，加一个 response hook，成功状态但 content-type
   既不是 JSON 也不是事件流时抛 `ModelEndpointError`。
3. `llm.py:208` `is_stream_interrupt`：`__cause__` 是 `ModelEndpointError` 时返回 False。不加的话会被当成断流，
   整轮重发好几次才报错。
4. `embedder.py:69` 同样关掉重定向。
5. 测试写进 `test_llm_client.py`、`test_embedder.py`：307 指向内网时只发 1 次请求，跳转目标没有收到请求。

**C 只能改**：`app/services/errors.py`、`app/services/errors_search.py`、`app/gateway/research.py`（只改 `:382` 那句文案）、
`tests/test_error_classification.py`。

**改法**：

1. 按 §4.4 加两个错误码常量；`LLM_BAD_REQUEST` 的说明里去掉「模型名不存在」。
2. `classify_llm_error`（`errors.py:405`）：`ModelEndpointError` 用 `errors_base.py:101` 的 `cause_chain` 找，**放在断流判断之前**。
3. 402 归额度用完；404、3xx 归新错误码；422 走 `_bad_request_classified`（`errors.py:533`）；429 且明说余额不足的归额度用完。
4. 写死 ANTHROPIC 的文案改成「请到设置页检查模型服务的……」：`errors.py:330`、`:386`、`:523`，`errors_search.py:98`，
   `research.py:382`。
5. `_not_configured_classified`（`errors.py:498`）**不改**：文案跟着异常走，`test_llm_client.py:59` 钉着异常原文。

**要写的测试**：§4.4 每一行一条，同时断言错误码、可重试、文案，并且用 `error_event_for`（`errors.py:969`）验证用户最终看到的。
另加两条：429 只有 `quota` 字样时仍是限流；带余额不足字样的 429 不是限流。

**主会话最后做**：

- `stages.py:416` 的 `_UNRECOVERABLE_CODES` 加 `llm_endpoint_invalid`（换模型还是同一个地址）。
- `_call_structured`：候选模型都试完、最后一个错误是 `llm_model_not_found` 时抛出来，不再静默返回 `None`。
  不能直接放进 `_UNRECOVERABLE_CODES`，那样部署层配的备用模型就没机会试了。
- `dashboard.py:179` 的文案去掉变量名。

### 段 4：测试连接接口（子代理 D）

> **2026-12-22 已做完**（主会话直接做的）。比原计划多一条：复杂任务模型带工具的请求被 400 / 404 拒绝时，
> 去掉工具再试一次；能通就报「不支持工具」，不报「模型名填错」。

**D 只能改**：新建 `app/services/model_check.py`、`tests/test_model_check.py`；改 `app/gateway/credentials.py`、
`app/schemas/credentials.py`；`tests/test_api_fuzz.py:33` 的排除规则加上 `/settings/credentials/test`。

**改法**：按 §4.5。补充几点：

- 有没有自己的 key 看 `ResolvedCredentials.user_anthropic_api_key`（`credentials.py:143`），不看生效的那把。
- 测试工具用 `ToolSpec`（`tools.py:131`），只有一个字符串参数。
- 错误用 `classify_llm_error` 分类，只把错误码和分类后的提示放进响应。
- 占用标记在 `finally` 里释放。超时和取消时也要释放。

**要写的测试**：

- 没有自己的 key、环境里有共享 key：给 400，并且假客户端**一次都没被调用**。
- 三个模型同名只测一次；不同名各一行。
- 模型不调用工具：`supports_tools` 是 false，不是报错。
- 模型名不存在、鉴权失败：接口仍是 200，对应行有正确的 `error_code`，响应里不含上游原文和 key。
- 第一次还没结束时第二次给 409；第一次**失败**之后第三次能正常开始。

### 段 5：设置页（子代理 E）

> **2026-12-22 已做完**（主会话直接做的，草图经用户点头）。比原计划多三条：
> 换了地址没换密钥时提醒（只提醒，不拦保存）；换到没有 Claude 模型的服务商时，简单任务和引用核对里
> 没动过的 Claude 名字自动改成跟随；只改别的服务（如联网搜索）时，不被旧的模型配置拦住。

**派之前**：设计稿里没有「服务商按钮」和「测试结果」这两块，主会话先画草图给用户看，用户点头再派。

**E 只能改**（都在 `apps/web/`）：

- `app/(dashboard)/settings/`：`components/ModelSection/`、`useCredentialsForm.ts`、`page.tsx`，新建 `providers.ts`、
  `components/ProviderPicker/`、`components/ConnectionTest/`
- `lib/api/settings.ts`；`lib/i18n/messages/{zh-CN,en}/` 的 `settings.ts`、`overview.ts`
- `e2e/fixtures/test.ts`，新建 `e2e/settings.spec.ts`

**先读**：根 `CLAUDE.md` §6「前端」；`docs/design/NEW-MODULES-PLAN.md` §2「门禁会拦的写法」；
`docs/TODO-frontend-a11y-platform-ui.md` 里设置页相关的条目。

**改法**：

1. `providers.ts`：§2.3 那张表做成前端常量，不存库。当前选中项按地址反推，对不上就是「自定义」。
   MiniMax、OpenRouter 的模型名示例从官方文档取，取不到就留空。
2. 点服务商按钮：填好地址，把模型框的占位换成这家的示例名。**不自动填模型名**，示例会过期。
3. 不让保存的两种情况，都要说明原因：
   - 选了 DeepSeek、Kimi、智谱、百炼、MiniMax，而复杂任务模型是空的或仍含 `claude`。
   - 地址里还有 `{WorkspaceId}`。
   自定义地址和 OpenRouter 不拦：它们可以提供 Claude 模型。
4. 显示实际请求地址（地址 + `/v1/messages`）。
5. 「测试连接」：有未保存的改动时不可用，提示先保存；结果逐个模型显示通不通、支不支持调用工具、耗时、原因。
6. 文案：`settings.ts` 里「由 Anthropic 提供」「中转站地址」「留空则使用 Anthropic 官方地址」，`overview.ts` 里
   「Anthropic 密钥已配置」，中英文一起改。

**要写的 e2e**：选服务商后地址填对；两种情况拦住保存；保存发出的内容正确；测试连接的成功和失败两种结果都能看到。

### 段 6：收尾（主会话）

1. `scripts/set_default_credentials.py:71-76` 加三个模型名参数。
2. `pyproject.toml:29` 的 `"anthropic>=0.84"` 改成 `"anthropic>=0.84,<2"`，重新锁 `uv.lock`。2.x 换了鉴权头和接口版本
   （[迁移指南](https://platform.claude.com/docs/en/api/migration-2026-10-21)），第三方接口跟不跟得上不知道。
   CI 会检查 `uv.lock` 只用官方 PyPI。
3. 跑 §6 的全部命令，加变异测试。
4. 文档：`docs/design/PROGRESS.md` 记进度；`docs/STRUCTURE.md` 补新文件；根 `CLAUDE.md` §6 补 §4.1–4.3 的规则；
   本地的 `docs/TODO-backend.md` BE-18 换成新方案，**那个文件绝不提交**。
5. 用户同意记录模型的话（§9），在这一段加可空列和迁移。

### 段 7：代码审查

`/code-review high`，范围是 `master...feat/custom-models`，参数里写明先读 `~/.claude/docs/CR-GUIDE.md`。
在 auto mode 下被拦的话，由主会话按那份指南自己审。发现先报告给用户，由用户定修哪些；最多两轮。

## 6. 验证命令

后端测试（沙箱里能跑。换目录是因为沙箱读不了 `apps/api/.env`）：

```bash
A="$(git rev-parse --show-toplevel)/apps/api"
cd "$TMPDIR" && env -i PATH="$PATH" HOME="$HOME" TMPDIR="$TMPDIR" PYTHONDONTWRITEBYTECODE=1 PYTHONPATH="$A" \
  ANTHROPIC_API_KEY=placeholder JWT_SECRET_KEY="$(printf '%040d' 0)" \
  GITHUB_OAUTH_CLIENT_ID=placeholder GITHUB_OAUTH_CLIENT_SECRET=placeholder \
  GITHUB_OAUTH_CALLBACK_URL=http://localhost:8000/api/v1/auth/github/callback COOKIE_SECURE=false \
  "$A/.venv/bin/python" -m pytest -c "$A/pyproject.toml" --rootdir "$A" \
  -q --no-header -p no:cacheprovider --maxfail=0 "$A/tests"
```

- **基线（2026-12-21 实测）**：1258 过、1 跳过、1 失败，约 13 秒。失败的是 `test_llm_client.py::test_tavily_client_is_cached`，
  沙箱不让读 certifi 的 `.pem`，和代码无关。
- 开发时把最后的 `"$A/tests"` 换成这一段涉及的测试文件。

后端静态检查（在 `apps/api` 里，基线都是干净的）：

```bash
.venv/bin/ruff check --no-cache app/ tests/ alembic/
```

```bash
.venv/bin/mypy --cache-dir=/dev/null app/
```

前端（2026-12-21 没有跑，命令来自根 `CLAUDE.md` 和 `apps/web/package.json`；构建和 e2e 要在沙箱外跑）：

```bash
pnpm --filter web exec tsc --noEmit
```

```bash
pnpm --filter web lint
```

```bash
pnpm --filter web build
```

```bash
pnpm --filter web test:e2e
```

互不依赖的命令同时跑。

## 7. 容易踩的坑

1. `tests/mutations.yaml` **逐字匹配**代码：改了被它匹配的行，变异测试就找不到目标、CI 会红。
   段 3 改 `faithfulness.py` 时就漏了 M14、M29。改完代码跑一遍 `uv run python -m tests.mutation`。
2. 测试连接会访问外网。不加进 `tests/test_api_fuzz.py:33` 的排除规则，CI 的接口随机测试可能真的往外发请求。
3. 引用核对模型的名字写错时，研究照常完成，报告标「无法校验」，不会报错。靠测试连接发现，第一期不改这个行为。
4. 域名解析到内网的地址仍然放行，`validate_base_url`（`credentials.py:347`）只挡字面上的内网地址。
   本机代理会把域名解析到 `198.18.x`，现在加解析检查会误拦，放到上公网之前再做。
5. 慢模型可能碰到单次 120 秒（`llm.py:43`）和整轮 180 秒无输出的上限（`research.py:95`）。先看试跑结果，不预先调。
6. 沙箱里 `git status` 会报 `apps/api/.env.example: Operation not permitted`，正常。
   提交要在沙箱外：pre-commit 钩子要跑 uv。
7. 临时脚本从标准输入喂给 python，不落文件，省得清理。

## 8. 进度表

| 段 | 状态 | 提交 | 用掉的额度（5 小时 / 周） | 备注 |
|---|---|---|---|---|
| 1 | 完成（2026-12-21） | 本地分支 `feat/custom-models`，`feat(api): 请求参数按模型名区分……`，未推送 | 约 7% / 不到 1%（26%→33%，27%→27%，提交前读数） | 全量 1291 过、1 跳过、1 失败（§6 那条证书用例）；ruff、mypy 干净；改坏 7 处都会红。没有用真 key 试过 |
| 2 | 完成（2026-12-22），等用户用真 key 试跑 | 本地分支 `feat/custom-models`，`feat(api): 用户配非 Claude 模型时……`，未推送 | 约 8% / 约 1%（2%→10%，33%→34%，提交前读数） | 全量 1339 过、1 跳过、1 失败（§6 那条证书用例）；ruff、mypy 干净；改坏 15 处都会红。没有用真 key 试过 |
| 3 | 完成（2026-12-22） | 本地分支 `feat/custom-models`，`feat: 模型报错按 12 类……` 等，未推送 | | 全量 1462 过、1 跳过、1 失败（§6 那条证书用例）；ruff、mypy、tsc、eslint 干净；浏览器测试 40 条全过。用户用 OpenRouter 免费模型试跑过 2 个，能跑完研究；其余各家没有用真 key 试过；智谱、百炼、MiniMax 走 Claude 兼容接口时的返回体格式 `[未核实]` |
| 4 | 完成（2026-12-22） | 本地分支 `feat/custom-models`，`feat(api): 测试连接接口……`，未推送 | | 全量结果同段 3；ruff、mypy 干净；改坏 8 处都会红。没有用真 key 试过；页面入口在段 5 |
| 5 | 完成（2026-12-22） | 本地分支 `feat/custom-models`，`feat(web): 设置页可选服务商……`，未推送 | | 浏览器测试 46 条全过（接口是假的）；tsc、eslint 干净；改坏 7 处都会红。没有用真 key 在页面上测过 |
| 6 | 完成（2026-12-22） | 本地分支 `feat/custom-models`，`feat: 报告记下写正文的模型……` 等，未推送 | | 全量 1467 过、1 跳过、0 失败（沙箱外）；浏览器测试 48 条全过；ruff、mypy、tsc、eslint、前端构建干净；变异测试 54 条都有效（M14、M29 的目标代码在段 3 改过，已改指向新代码） |
| 7 | 完成（2026-12-22） | 同上 | | 段 1–3：首审 8 条，全部修完并复审。段 4–6：首审 4 条（跟随的模型没跟着换、换服务商后旧模型名仍能保存、测试结果不播报、搜索鉴权提示矛盾），全部修完并复审 |

## 9. 等用户定的事

**已获许可（用户 2026-12-21 说「允许开工」）**：

1. 为这个功能放开根 `CLAUDE.md` §1「不改 `apps/api`」的约定。
2. 每段验证通过后，在本地分支 `feat/custom-models` 提交一次，**不推送**。

没有许可的：推送、用真 key 调模型、改计划范围、提交 `docs/TODO-backend.md`。

**还没定、不挡开工的**：

1. ~~报告里要不要记录用了哪个模型~~：用户 2026-12-22 定「要记」，段 6 已做。
2. 有没有必须直连的 OpenAI、Gemini 或 xAI 官方接口。有才需要第二期。
3. 设置接口会把用户自己的 key 明文回显（`gateway/credentials.py` 的 `_echo`），和根 `CLAUDE.md` §6 的「永不回显」冲突，
   以哪边为准。
