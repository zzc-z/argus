"""写入共享默认凭据——全库一行，所有没自己配的用户共用。

开箱即用的落点：部署时跑一次这个脚本，把 API key 写进共享默认行
（**加密存储**），之后任何人登录都能直接用，不需要自己配。

## 为什么是命令行而不是页面

共享默认行是**全局**配置——改它会影响所有用户。项目里没有管理员
角色（用户表没有 role 列），所以「让任意登录用户能改全局配置」=
「任何注册用户都能改全站配置」。命令行脚本只有能操作服务器的人能跑。

## 用法

    cd apps/api
    .venv/bin/python scripts/set_default_credentials.py \
        --anthropic-key sk-ant-... \
        --anthropic-base-url https://llmapi.pro \
        --tavily-key tvly-... \
        --firecrawl-key fc-... \
        --embedding-key sk-... \
        --embedding-base-url https://dashscope.aliyuncs.com/compatible-mode/v1

用非 Claude 模型时，地址和模型名要一起写（模型名在服务商的文档里查）：

    .venv/bin/python scripts/set_default_credentials.py \
        --anthropic-key ... \
        --anthropic-base-url https://open.bigmodel.cn/api/anthropic \
        --complex-model glm-5.3

另外两个模型不写就跟着复杂任务模型。

**只传要改的字段**——没传的字段保持原值（部分更新）。

**清空某一项用 `--clear`**——例如 ``--clear tavily_key``。
传空字符串（``--tavily-key ""``）**不会**清空：空串按「没传」跳过，
什么都不会写。这与后端接口的约定不同（那边空串也是「忽略」），
所以清空只能走 ``--clear``。

## 前置条件

**无。** 主密钥会自动生成到 ``apps/api/.credentials.key``
（见 ``app/services/secret_store.py``）——不需要配 ``.env``。

多实例部署时用 ``CREDENTIALS_ENCRYPTION_KEY`` 环境变量指定共享的
那把 key（各实例必须一致，否则一台写的密文另一台解不开）。

## key 不回显

脚本**不回显** key 的值，只说「写了哪些字段」。

⚠️ key 会进 shell 历史——所以别把真 key 直接写在命令行里。
用环境变量传（``--anthropic-key "$MY_KEY"``）能避开 shell 历史，
但环境变量同样会被子进程看到（``ps e``）。要彻底避开就把 key 写进
一个权限 0600 的文件，用 ``$(cat /path/to/key)`` 读出来。
"""

import argparse
import asyncio
import logging
import os
import sys
from pathlib import Path
from typing import Literal

# 从仓库任意位置调用都能 import 到 app 包。
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

os.environ.setdefault("LOG_LEVEL", "ERROR")
logging.disable(logging.CRITICAL)

from app.db import SessionLocal  # noqa: E402
from app.models.credentials import SCOPE_DEFAULT, ProviderCredentials  # noqa: E402
from app.services.credentials import InvalidBaseUrlError, validate_base_url  # noqa: E402
from app.services.secret_store import encrypt_secret  # noqa: E402


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="写入共享默认凭据（加密存储，全库一行）",
    )
    parser.add_argument("--anthropic-key", help="模型服务的 API key")
    parser.add_argument("--anthropic-base-url", help="模型服务的 API 地址（要兼容 Anthropic 协议）")
    parser.add_argument("--complex-model", help="复杂任务模型：检索、写报告")
    parser.add_argument("--simple-model", help="简单任务模型：拆解问题、分析、写摘要")
    parser.add_argument("--critic-model", help="引用核对模型")
    parser.add_argument("--tavily-key", help="Tavily API key")
    parser.add_argument("--firecrawl-key", help="Firecrawl API key（第二个联网搜索 provider）")
    parser.add_argument("--embedding-key", help="嵌入服务 API key")
    parser.add_argument("--embedding-base-url", help="嵌入服务 OpenAI 兼容端点")
    parser.add_argument(
        "--clear",
        action="append",
        default=[],
        metavar="FIELD",
        help="清空某个字段（可重复）。FIELD: anthropic_key / anthropic_base_url / "
        "complex_model / simple_model / critic_model / "
        "tavily_key / firecrawl_key / embedding_key / embedding_base_url",
    )
    return parser.parse_args()


_Kind = Literal["secret", "url", "text"]

# 参数名 → (模型列名, 值的种类)
_FIELD_MAP: dict[str, tuple[str, _Kind]] = {
    "anthropic_key": ("anthropic_api_key", "secret"),
    "anthropic_base_url": ("anthropic_base_url", "url"),
    "complex_model": ("anthropic_complex_model", "text"),
    "simple_model": ("anthropic_default_model", "text"),
    "critic_model": ("anthropic_critic_model", "text"),
    "tavily_key": ("tavily_api_key", "secret"),
    "firecrawl_key": ("firecrawl_api_key", "secret"),
    "embedding_key": ("embedding_api_key", "secret"),
    "embedding_base_url": ("embedding_base_url", "url"),
}


class _UsageError(Exception):
    """命令行参数有误。消息直接打给用户。"""


def _cleared_columns(names: list[str]) -> list[str]:
    """``--clear`` 指名的字段 → 列名。字段名不认识就报错。"""
    unknown = [raw for raw in names if raw.strip() not in _FIELD_MAP]
    if unknown:
        raise _UsageError(
            f"未知的字段名：{', '.join(unknown)}\n可用：{', '.join(sorted(_FIELD_MAP))}"
        )
    return [_FIELD_MAP[raw.strip()][0] for raw in names]


def _stored_value(column: str, kind: _Kind, raw: str) -> str | None:
    """传入的值 → 落库的值：key 加密；地址过 SSRF 校验；模型名原样。"""
    if kind == "secret":
        return encrypt_secret(raw)
    if kind == "text":
        return raw
    # base_url 是服务端出站地址：与设置页的写入路径同一道 SSRF 校验
    # （协议白名单 + 拒内网/本机），否则这个脚本就是绕过校验的后门。
    try:
        return validate_base_url(raw)
    except InvalidBaseUrlError as exc:
        raise _UsageError(f"{column} 不合法：{exc}") from exc


def _collect_updates(args: argparse.Namespace) -> dict[str, str | None]:
    """把命令行参数收成「要写的列 → 值」。值为 None 表示清空。

    **「清空」优先于传值**：``--clear tavily_key --tavily-key sk-new`` 时
    清空生效，否则传值会把它覆盖掉（--clear 就白写了）。
    空串按「没传」跳过（不是清空）。
    """
    cleared = dict.fromkeys(_cleared_columns(args.clear))
    provided = {
        column: _stored_value(column, kind, value)
        for arg_name, (column, kind) in _FIELD_MAP.items()
        if column not in cleared and (value := (getattr(args, arg_name, None) or "").strip())
    }
    return {**cleared, **provided}


async def main() -> int:
    args = parse_args()

    try:
        updates = _collect_updates(args)
    except _UsageError as exc:
        print(exc, file=sys.stderr)
        return 2

    if not updates:
        print("没有要写入的字段。用 --help 看用法。")
        return 2

    async with SessionLocal() as db:
        row = await ProviderCredentials.find_default(db)
        if row is None:
            row = ProviderCredentials(user_id=None, scope=SCOPE_DEFAULT)
            db.add(row)
        for column, value in updates.items():
            setattr(row, column, value)
        await db.commit()

    # 不回显 key 的值——只说写了哪些字段。
    print(f"已写入共享默认凭据（{len(updates)} 项）：")
    for column in updates:
        print(f"  - {column}")
    print("提示：key 加密存储，主密钥在 apps/api/.credentials.key（与数据库一起备份）。")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
