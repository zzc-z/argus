"""用户资料响应模型。"""

from typing import Self

from pydantic import BaseModel, ConfigDict, Field, model_validator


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

    @model_validator(mode="after")
    def _check_avatar_url(self) -> Self:
        """头像只接受 http/https。

        **`javascript:` 协议会变成 XSS 载体**——前端把它塞进 `<img src>`，
        老浏览器会执行里面的脚本。所以在这里挡掉，而不是指望前端过滤。

        空串当作「清空头像」（前端清空按钮发的是空串，不是 null）。
        """
        if self.avatar_url is None or self.avatar_url == "":
            return self
        if not self.avatar_url.startswith(("http://", "https://")):
            raise ValueError("头像地址只接受 http/https")
        return self
