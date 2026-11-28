"""用户资料响应模型。"""

from typing import Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class MeResponse(BaseModel):
    """当前登录用户的公开资料。

    字段都可为空：OAuth 用户可能隐藏邮箱，也可能没设头像。
    """

    model_config = ConfigDict(from_attributes=True)

    id: int = Field(description="argus 用户 id")
    email: str | None = Field(default=None, description="主邮箱，可能为空")
    display_name: str | None = Field(default=None, description="展示名")
    avatar_url: str | None = Field(default=None, description="头像地址")


class MeUpdate(BaseModel):
    """改自己的资料。只收展示名与头像地址。

    ## 为什么 email 不在这里

    email 是登录身份的一部分（OAuth 账号的唯一标识）。改它会让
    「这个账号是谁」和「OAuth 那边认的账号」对不上——要改应该走
    「绑定另一个邮箱」的流程，不是改个字段。

    ## extra="forbid"

    拼错的字段名会静默被忽略（比如 `displayname`），用户以为改成功了
    其实没改。直接 422 报错比假装成功好。
    """

    model_config = {"extra": "forbid"}

    display_name: str | None = Field(default=None, max_length=100, description="展示名")
    avatar_url: str | None = Field(
        default=None,
        max_length=512,
        description="头像地址。只接受 http/https。",
    )

    @field_validator("display_name")
    @classmethod
    def _strip_display_name(cls, value: str | None) -> str | None:
        """纯空白的展示名当作「清空」。

        不 strip 的话 `"   "` 会被原样写进库——用户资料显示一串空格，
        任何直接读 ``display_name`` 原值的地方（报告作者名、导出、审计
        日志）都显示空白。空串已经表示「清空」了（写入时 `value or None`），
        纯空白同理。
        """
        if value is None:
            return None
        stripped = value.strip()
        return stripped or None

    @model_validator(mode="after")
    def _check_avatar_url(self) -> Self:
        """头像只接受 http/https 协议。

        **`javascript:` 协议会变成 XSS 载体**——前端把它塞进 `<img src>`，
        老浏览器会执行里面的脚本。所以在这里挡掉，而不是指望前端过滤。

        空串当作「清空头像」（前端清空按钮发的是空串，不是 null）。

        ## 这里只挡「会执行脚本的协议」，不挡内网地址

        ``http://169.254.169.254/...`` 这类内网地址**能通过**——本字段
        目前只塞进浏览器的 ``<img src>``，浏览器拉图不读响应体，构不成
        SSRF。但将来若把这个 URL 拿到服务端抓取（预览卡片、头像同步），
        就成了 SSRF 通道。

        **要挡内网的话复用** ``app/services/credentials.py`` 的
        ``validate_base_url``（协议白名单 + 拒内网/本机）。现在不挡，
        是因为「用户给自己设头像指向自己的内网服务」不是攻击面——
        能设头像的人就是那个用户本人。
        """
        if self.avatar_url is None or self.avatar_url == "":
            return self
        if not self.avatar_url.startswith(("http://", "https://")):
            raise ValueError("头像地址只接受 http/https")
        return self
