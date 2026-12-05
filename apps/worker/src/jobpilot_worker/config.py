"""Runtime configuration loaded strictly from environment variables."""

from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

_DEFAULT_SOURCES_PATH = Path(__file__).resolve().parents[2] / "sources.json"


class WorkerSettings(BaseSettings):
    """Configuration for JobPilot worker processes."""

    model_config = SettingsConfigDict(
        env_prefix="",
        extra="ignore",
        case_sensitive=False,
    )

    database_url: str = Field(default="", alias="DATABASE_URL")
    app_base_url: str = Field(default="http://localhost:3000", alias="APP_BASE_URL")
    worker_api_secret: str = Field(default="", alias="WORKER_API_SECRET")
    github_token: str = Field(default="", alias="GITHUB_TOKEN")
    telegram_bot_token: str = Field(default="", alias="TELEGRAM_BOT_TOKEN")
    telegram_allowed_chat_id: str = Field(default="", alias="TELEGRAM_ALLOWED_CHAT_ID")
    gmail_imap_user: str = Field(default="", alias="GMAIL_IMAP_USER")
    gmail_imap_app_password: str = Field(default="", alias="GMAIL_IMAP_APP_PASSWORD")
    gmail_alerts_label: str = Field(default="JobPilot/Alertas", alias="GMAIL_ALERTS_LABEL")
    match_notify_threshold: int = Field(default=75, alias="MATCH_NOTIFY_THRESHOLD")
    sources_path: str = Field(default=str(_DEFAULT_SOURCES_PATH), alias="SOURCES_PATH")
    scraper_dry_run: bool = Field(default=True, alias="SCRAPER_DRY_RUN")
    log_level: str = Field(default="INFO", alias="LOG_LEVEL")


def load_settings() -> WorkerSettings:
    """Return validated worker settings from the environment."""
    return WorkerSettings()
