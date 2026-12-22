from __future__ import annotations

import os
from functools import lru_cache
from urllib.parse import quote_plus

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "dev"
    service_name: str = "ticketbus-backend"

    db_host: str = "db"
    db_port: int = 5432
    db_name: str = "ticketbus"
    db_app_user: str = "tb_app"
    db_app_password: str = ""
    db_report_user: str = "tb_report"
    db_report_password: str = ""
    db_app_url: str = ""
    db_report_url: str = ""

    jwt_secret_key: str = "dev-insecure-change-me-in-env"
    jwt_algorithm: str = "HS256"
    hmac_enc_key: str = ""

    # Thời hạn token (giây) — đọc từ cấu hình, không gán cứng trong logic
    access_token_ttl_seconds: int = 900  # 15 phút
    refresh_ttl_passenger_seconds: int = 30 * 86400  # 30 ngày
    refresh_ttl_staff_app_seconds: int = 30 * 86400  # 30 ngày
    refresh_ttl_pos_counter_seconds: int = 12 * 3600  # tối đa 12 giờ
    refresh_ttl_admin_seconds: int = 8 * 3600  # 8 giờ

    # OTP
    otp_ttl_seconds: int = 300
    otp_max_attempts: int = 5

    # Lưu tệp ảnh (volume Docker)
    uploads_dir: str = "/app/uploads"

    # CORS cho Vite dev server
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    def effective_app_db_url(self) -> str:
        if self.db_app_url:
            return self.db_app_url
        pw = self.db_app_password or os.getenv("DB_APP_PASSWORD", "")
        return (
            f"postgresql+psycopg://{quote_plus(self.db_app_user)}:{quote_plus(pw)}"
            f"@{self.db_host}:{self.db_port}/{self.db_name}"
        )

    def effective_report_db_url(self) -> str:
        if self.db_report_url:
            return self.db_report_url
        pw = self.db_report_password or os.getenv("DB_REPORT_PASSWORD", "")
        return (
            f"postgresql+psycopg://{quote_plus(self.db_report_user)}:{quote_plus(pw)}"
            f"@{self.db_host}:{self.db_port}/{self.db_name}"
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
