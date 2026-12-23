"""``scripts/set_default_credentials.py`` 的模型名参数。

地址校验那条在 ``test_credentials.py``（``test_default_credentials_script_rejects_…``）。
"""

from __future__ import annotations

import os
import sqlite3
import subprocess
import sys
from pathlib import Path

from sqlalchemy import create_engine

from app.models import Base

_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "set_default_credentials.py"
_MODELS = "anthropic_complex_model, anthropic_default_model, anthropic_critic_model"


def _run(tmp_path: Path, *args: str) -> tuple[str | None, ...]:
    """在临时库上跑脚本，返回默认行的三个模型名。

    子进程的工作目录是空的临时目录：读不到开发环境的 .env，也写不到开发库。
    """
    db_path = tmp_path / "scratch.db"
    engine = create_engine(f"sqlite:///{db_path}")
    Base.metadata.create_all(engine)
    engine.dispose()

    proc = subprocess.run(
        [sys.executable, str(_SCRIPT), *args],
        cwd=tmp_path,
        env={**os.environ, "DATABASE_URL": f"sqlite+aiosqlite:///{db_path}"},
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, proc.stdout + proc.stderr

    with sqlite3.connect(db_path) as conn:
        row: tuple[str | None, ...] = conn.execute(
            f"SELECT {_MODELS} FROM provider_credentials WHERE scope = 'default'"
        ).fetchone()
    return row


def test_model_names_are_stored_as_typed_in_their_own_columns(tmp_path: Path) -> None:
    """带斜杠和冒号的名字（OpenRouter）不能被当成地址拦下或改写。"""
    row = _run(
        tmp_path,
        "--complex-model",
        "z-ai/glm-5.3:free",
        "--simple-model",
        "glm-5.3-air",
        "--critic-model",
        "kimi-k3",
    )

    assert row == ("z-ai/glm-5.3:free", "glm-5.3-air", "kimi-k3")


def test_clear_only_removes_the_named_model(tmp_path: Path) -> None:
    _run(tmp_path, "--complex-model", "glm-5.3", "--critic-model", "kimi-k3")

    assert _run(tmp_path, "--clear", "critic_model") == ("glm-5.3", None, None)
