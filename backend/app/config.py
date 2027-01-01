import os
import secrets
from functools import lru_cache
from pathlib import Path
from pydantic import Field, ValidationInfo, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_IS_VERCEL = os.environ.get("VERCEL") == "1"


def normalize_database_url(url: str) -> str:
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+" not in url.split("://", 1)[0]:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    return url


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    POSTGRES_URL: str | None = None
    DATABASE_URL: str | None = None
    SQLITE_FALLBACK_URL: str = "sqlite:///./mfg_visualiq.db"
    DEV_MODE: bool = False
    SECRET_KEY: str = Field(default=None, validate_default=True, repr=False)
    STORAGE_DIR: str = "/tmp/storage" if _IS_VERCEL else "./storage"
    ALLOW_PUBLIC_SIGNUP: bool = False
    COOKIE_SECURE: bool = _IS_VERCEL
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    AUTH_COOKIE_NAME: str = "cmms_session"
    REFRESH_COOKIE_NAME: str = "cmms_refresh"
    AZURE_OPENAI_ENDPOINT: str | None = None
    AZURE_OPENAI_API_KEY: str | None = None
    AZURE_OPENAI_API_VERSION: str | None = None
    AZURE_OPENAI_DEPLOYMENT: str | None = None
    AZURE_AI_SEARCH_ENDPOINT: str | None = None
    AZURE_AI_SEARCH_API_KEY: str | None = None

    @field_validator("SECRET_KEY", mode="before")
    @classmethod
    def validate_signing_key(cls, value: object, info: ValidationInfo) -> str:
        if value is None and info.data.get("DEV_MODE") is True:
            return secrets.token_urlsafe(48)
        if not isinstance(value, str) or not value.strip():
            raise ValueError("Set a nonempty SECRET_KEY. Only development mode allows omission.")
        return value

    @field_validator("SQLITE_FALLBACK_URL")
    @classmethod
    def validate_fallback(cls, value: str) -> str:
        if not value.startswith("sqlite:///"):
            raise ValueError("SQLITE_FALLBACK_URL must be a SQLite URL")
        return value

    @property
    def normalized_database_url(self) -> str:
        return normalize_database_url(self.POSTGRES_URL or self.DATABASE_URL or self.SQLITE_FALLBACK_URL)

    @property
    def cors_origin_list(self) -> list[str]:
        allowed = {"http://localhost:5173", "http://127.0.0.1:5173"}
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip() in allowed]

    @property
    def storage_path(self) -> Path:
        p = Path(self.STORAGE_DIR)
        p.mkdir(parents=True, exist_ok=True)
        return p


@lru_cache
def get_settings() -> Settings:
    return Settings()
