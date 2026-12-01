from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/todopilot"
    jwt_secret: str = "change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 525600
    smtp_host: str = "smtp.gmail.com"
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    llm_model: str = "gpt-4o-mini"
    llm_api_key: str = ""
    llm_api_base: str = ""
    llm_debug: bool = False
    admin_email: str = ""  # email of admin user (gets is_admin=True on login)
    google_client_id: str = ""  # Google OAuth Client ID for sign-in
    mcp_allowed_origins: str = "https://todo.teron.netcraze.pro"
    upload_dir: str = "uploads"
    ai_daily_limit: int = 50  # max AI requests per user per day (0 = unlimited)
    ai_daily_warn: int = 40   # show warning after this many requests
    log_level: str = "INFO"
    log_format: str = "json"  # "json" or "text"

    model_config = {"env_file": ".env", "extra": "ignore"}


settings = Settings()
