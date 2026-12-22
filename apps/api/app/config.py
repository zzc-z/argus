"""应用配置：唯一允许直接读取环境变量的地方。

所有其他模块必须通过 ``get_settings()`` 拿配置，不要直接 import 进程 env。
"""

from functools import lru_cache

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """运行时配置。

    字段顺序就是 .env.example 的顺序——保持一致便于人对照。
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,  # 允许 GITHUB_OAUTH_CLIENT_ID 和 github_oauth_client_id 都能识别
        extra="ignore",
    )

    # ── 运行时 ────────────────────────────────────────────────
    app_env: str = Field(default="dev", description="dev | test | prod")
    debug: bool = Field(default=False)
    api_host: str = Field(default="127.0.0.1")
    api_port: int = Field(default=8000)
    cors_origins: list[str] = Field(default_factory=lambda: ["http://localhost:3000"])

    # ── 数据库 ────────────────────────────────────────────────
    # 默认 sqlite 是为了 W1 Day 2 上半不依赖 Docker。
    # 真 Postgres 切换：DATABASE_URL=postgresql+asyncpg://user:pwd@host:5432/db
    database_url: str = Field(
        default="sqlite+aiosqlite:///./argus.db",
        description="SQLAlchemy async URL（必须带 +asyncpg 或 +aiosqlite）",
    )

    # ── Redis ─────────────────────────────────────────────────
    # W1 Day 2 上半用 fakeredis 内存版；Docker 装好后改 redis://localhost:6379/0
    redis_url: str = Field(default="memory://")

    # ── OAuth (GitHub) ────────────────────────────────────────
    # SecretStr：打印时只显示 '**********'，避免日志/traceback 泄露。
    github_oauth_client_id: str | None = Field(default=None)
    github_oauth_client_secret: SecretStr | None = Field(default=None)
    github_oauth_callback_url: str = Field(
        default="http://localhost:8000/auth/github/callback",
    )

    # ── JWT / Session ──────────────────────────────────────────
    # argus 自己的登录票据。与 OAuth secret 必须独立——两者泄露后果不同，
    # 共用一把钥匙等于把两把锁做成一把。
    # 生成：python3 -c "import secrets; print(secrets.token_urlsafe(48))"
    jwt_secret_key: SecretStr | None = Field(default=None)
    jwt_algorithm: str = Field(default="HS256")
    jwt_expire_seconds: int = Field(default=7 * 24 * 60 * 60)  # 7 天

    # ── 凭据加密 ───────────────────────────────────────────────
    # 凭据表里的 API key 用 Fernet 加密后存（见 services/secret_store.py）。
    #
    # **这是可选的**——不配也能跑：主密钥会自动生成并写到
    # ``apps/api/.credentials.key``（与 argus.db 同目录）。
    #
    # 什么时候才需要显式配：多实例 / 容器编排——各实例必须共享同一把
    # key，否则一台写的密文另一台解不开。语义与 n8n 的
    # ``N8N_ENCRYPTION_KEY`` 一致（n8n 也是「不配就自动生成到
    # ``~/.n8n/config``，配了就用你的」）。
    #
    # **不复用 JWT_SECRET_KEY**：那个密钥会为了踢掉旧会话而轮换，
    # 轮换后所有存量密文都解不开——等于整库凭据报废。两个用途的
    # 密钥必须独立。
    #
    # 生成：python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    credentials_encryption_key: SecretStr | None = Field(default=None)

    # 默认 **True**：OWASP Session Management 要求会话 cookie 必须带 Secure。
    #
    # 2026-10-14 改。原先是 False，理由写着「生产部署改 true，显式配置而非按
    # 环境自动切换，避免线上漏改」——那个论证是反的。一个没写的环境变量就是
    # False，线上不会有任何东西报错；而「漏改」正是这种默认值最常见的失败方式。
    # 反过来，默认 True 时开发环境的漏改只导致本地登不上，一眼就能看出来。
    #
    # 本地开发走 http://localhost，需在 .env 里显式设 COOKIE_SECURE=false。
    cookie_secure: bool = Field(default=True)
    # 登录成功后把浏览器送回的前端地址
    frontend_base_url: str = Field(default="http://localhost:3000")

    # ── LLM ─────────────────────────────────────────────────────
    anthropic_api_key: SecretStr | None = Field(default=None)
    openai_api_key: SecretStr | None = Field(default=None)

    # Tavily（联网搜索工具）。与 LLM key 独立——它只买「搜索」这一项能力，
    # 泄露后果也比 LLM key 轻。没填时 tavily_search 工具返回错误字符串给模型，
    # agent 循环照常跑完，只是搜不到东西。
    tavily_api_key: SecretStr | None = Field(default=None)

    # Firecrawl（联网搜索工具的第二个 provider）。与 Tavily 同级——
    # 谁配了用谁，见 ``services/search.py`` 的 provider 选择顺序。
    #
    # Firecrawl 的独特之处：搜索时可以顺带抓全文（``scrapeOptions``），
    # 且 news 结果带发布日期——Tavily 不一定有。
    firecrawl_api_key: SecretStr | None = Field(default=None)

    # Firecrawl 的 API 根地址。留空走官方（https://api.firecrawl.dev）。
    # 这是部署层的地址（自建部署、测试打桩用）；用户自己的地址在设置页填，
    # 两者不混用，见 ``services/credentials.py`` 的 ``_search_pair``。
    firecrawl_base_url: str | None = Field(default=None)

    # 「模型自带搜索」用的模型（Anthropic 服务端 web_search 工具）。
    #
    # **刻意与主循环的模型分开**：服务端搜索不是所有模型都支持。
    # 实测（2026-11-29，中转站 d.llmapi.pro）：
    #   claude-sonnet-5  ✅ 8 条结果
    #   claude-haiku-5-5 ❌ 0 条（HTTP 200，模型回「工具未提供」）
    #   claude-opus-5-5  ❌ 0 条
    #
    # 失败的样子是**静默的**——不抛异常、响应里没有结果块。所以这个
    # 模型必须固定成一个实测可用的，不能跟着用户配的 complex_model 走。
    search_model: str = Field(default="claude-sonnet-5")

    # 失效链接检查是否放行 198.18.0.0/15。默认关：那不是公网地址。
    # 本机开着 fake-ip 模式的代理时，所有域名都会解析到这一段，不打开的话
    # 每条链接都会被当成内网跳过，检查等于没做。只影响这一项检查，
    # 按网址抓取资料仍然拒绝这一段。
    link_check_allow_fake_ip: bool = Field(default=False)

    # 中转站 base_url：留空走 Anthropic 官方（https://api.anthropic.com）。
    # 用第三方中转站时填对应地址，例如 https://llmapi.pro。
    # 注意：中转站返回的 model 实际身份不一定是字段名标称的版本——
    # ANTHROPIC_*_MODEL 字段值必须用中转站能认的 alias，否则请求会 404。
    anthropic_base_url: str | None = Field(default=None)

    # 任务级默认 model（complex = 复杂任务 / default = 简单任务）。
    # **实际路由**（2026-11-18 实测，不是照 sprint-plan.md 抄的）：
    #   - complex_model  ：Researcher / Writer（主循环）/ Critic
    #   - default_model ：Supervisor / Analyst / Summarizer
    #
    # Critic 走 complex 是**实测选择**：它逐条判定「这句话能不能从它引用的
    # 原文得到」，20 条引用 15k tokens 输入，判「说反了」和「数字错了 40 倍」
    # 需要真读原文——不是 supervisor / analyst 那种结构化短输出。
    #
    # **Haiku 4.5 已于 2026-10-15 退役**——必须用 Haiku 5 系列。
    # 留着 4.5 的实测症状：中转站仍接受这个 alias，但长生成会被掐断
    # （RemoteProtocolError，用户看到「生成一半→清空→再生成」）。
    anthropic_complex_model: str = Field(default="claude-sonnet-5")
    anthropic_default_model: str = Field(default="claude-haiku-5-5")

    # 按 agent 路由的可选覆盖（留空则退到 complex_model / default_model，
    # 见 ``llm.model_for``）。
    # Day 3 单 agent 阶段可只填 anthropic_complex_model，其他 6 个留空。
    anthropic_supervisor_model: str | None = Field(default=None)
    anthropic_researcher_model: str | None = Field(default=None)
    anthropic_writer_model: str | None = Field(default=None)
    anthropic_analyst_model: str | None = Field(default=None)
    anthropic_summarizer_model: str | None = Field(default=None)

    # Critic（引用忠实度判定者）的模型。
    #
    # ⚠️ **必须与 Writer 实际使用的型号不同**。Writer 走
    # ``anthropic_complex_model``（主循环硬编码，``anthropic_writer_model``
    # 这个配置项**全仓无人读取**），所以 critic 留空时两者是同一个模型
    # ——自偏好偏差（arXiv 2410.21819）会让通过率系统性偏高，且不会报错。
    # 启动时（``llm.get_anthropic_client``）会断言这一点，同型号拒绝启动。
    anthropic_critic_model: str | None = Field(default=None)

    # 每个角色的**备胎模型**（fallback）。
    #
    # 业界通行的三层模型路由（Oracle / AWS / MLflow）：主模型挂了自动切备胎，
    # 而不是让用户盯着转圈等错误。留空表示该角色没有备胎——
    # 主模型失败时直接报错。
    #
    # 格式：逗号分隔的 alias 列表，按顺序尝试。第一个成功就用它。
    anthropic_fallback_models: str = Field(
        default="",
        description="逗号分隔的备胎模型 alias，按顺序尝试。留空=无备胎。",
    )

    # ── Embedding（RAG 检索用）────────────────────────────────
    # 嵌入模型与聊天模型是两回事：它把文字变成 1536 个数字，不生成内容。
    # OpenAI 官方只收境外信用卡，所以默认走阿里云百炼的 OpenAI 兼容端点
    # （支付宝可付，新用户送 100 万 token，90 天有效）。
    # 想换回官方把 base_url 留空、key 换成 sk- 开头的即可，代码不用动。
    embedding_api_key: SecretStr | None = Field(default=None)
    embedding_base_url: str | None = Field(
        default="https://dashscope.aliyuncs.com/compatible-mode/v1",
        description="OpenAI 兼容端点。留空则用官方 https://api.openai.com/v1",
    )
    embedding_model: str = Field(
        default="text-embedding-v4",
        description="百炼的 text-embedding-v4 可选维度 1536；"
        "OpenAI 官方对应模型名是 text-embedding-3-small",
    )
    embedding_dimensions: int = Field(
        default=1536,
        description="必须与 vectorstore.EMBEDDING_DIM 一致——维度写在建表 DDL 里，"
        "改了要重建索引表",
    )

    # 原始文件存哪。存文件是因为摄取失败后用户要能重跑（可能只是没配 key），
    # 不存就只能让用户重新上传。W3 换 S3/MinIO 时只改 services/storage.py。
    source_upload_dir: str = Field(
        default="./uploads",
        description="上传文件目录，相对路径以 process cwd 为基准",
    )


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """返回进程内单例 Settings。

    用 lru_cache 避免每次调用都重读 .env。测试里 ``get_settings.cache_clear()`` 可重置。
    """
    return Settings()
