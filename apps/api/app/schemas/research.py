"""研究提问的请求 / 响应模型。

只放 HTTP 边界该有的校验。流式相关的判断一律不在这里做——开流之后
HTTP 状态码已经发出，改不了了，报错只能走 SSE 的 error 事件。
"""

from pydantic import BaseModel, Field, field_validator

# 提问长度上限。2000 字足够写一个具体的研究问题，再长通常是误粘贴。
MAX_QUESTION_LENGTH = 2000


class AskRequest(BaseModel):
    """研究提问的请求体。"""

    question: str = Field(
        min_length=1,
        max_length=MAX_QUESTION_LENGTH,
        description="要研究的问题。空字符串或纯空白会被拒绝。",
    )

    replace_run_id: str | None = Field(
        default=None,
        description=(
            "这一轮要**取代**的 run id（同一标签页里重问时传上一轮的 id）。"
            "服务端会取消它——不取消的话上一轮会继续烧 token 并占着并发槽位。"
        ),
    )
    """要取代的 run id。

    **为什么按 id 而不是「用户最近一轮」。** 用户可能开着两个标签页各跑
    一个研究——按「最近一轮」取消的话，第二个标签页一提问就把第一个
    标签页的生成掐掉了。前端知道**自己**这个标签页正在跑哪一轮（URL
    里的 run id），所以精确传上来，服务端只取消这一个。

    别的用户或不存在的 id 一律忽略（不报错）——那只是「没有要取消的
    东西」，不是用户的错。
    """

    parent_report_id: int | None = Field(
        default=None,
        description=(
            "这一轮是**追问**时，指向它所追问的那份报告 id。"
            "不传 = 这是首轮。落盘时写进 reports.parent_report_id，"
            "侧边栏据此把多轮追问折成一组。"
        ),
    )
    """追问指向的父报告 id。

    归属在**开流之前**校验：不是自己的或不存在 → 404。理由与 ``replace_run_id``
    不同——那个是「没有要取消的东西」所以忽略；这个指向的是**用户的报告**，
    指错了会让报告挂到别人的会话下面，所以必须报错。
    """

    space_id: int | None = Field(
        default=None,
        description=(
            "在哪个研究空间里提问。本地检索只查这个空间的资料，写作遵守空间的研究要求，"
            "报告落盘后归入该空间。不传 = 查全部资料，报告不进任何空间；"
            "追问不会自动沿用父报告的空间，要自己传。不是自己的或不存在 → 404。"
        ),
    )

    web: bool = Field(default=True, description="能不能搜公开网络。false = 只用私有资料。")

    @field_validator("question")
    @classmethod
    def _not_blank(cls, value: str) -> str:
        """挡掉纯空白。

        ``min_length=1`` 只看字符数，``"   "`` 和 ``"\\n\\t"`` 都能过。
        空白提问会白白触发一次完整的多轮模型调用（几十秒 + 真实 token
        花费），必须在开流前就拒掉。
        """
        if not value.strip():
            raise ValueError("问题不能为空白")
        return value
