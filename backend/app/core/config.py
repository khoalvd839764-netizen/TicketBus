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
    cccd_hash_key: str = ""
    device_cert_private_key: str = ""

    # Múi giờ nghiệp vụ: CURRENT_DATE của mọi kết nối database tính theo múi giờ này
    business_timezone: str = "Asia/Ho_Chi_Minh"

    # Thời hạn thiết bị, challenge và mã duyệt (giây) — đọc từ cấu hình
    device_challenge_ttl_seconds: int = 120
    device_enrollment_ttl_seconds: int = 24 * 3600  # 24 giờ
    device_cert_ttl_seconds: int = 365 * 86400  # 1 năm
    # Còn ít hơn chừng này thì đăng nhập, đăng ký lại cùng khóa được cấp hạn mới
    device_cert_renew_before_seconds: int = 30 * 86400
    device_poll_after_seconds: int = 5
    pairing_code_length: int = 6

    # Thời hạn token (giây) — đọc từ cấu hình, không gán cứng trong logic
    access_token_ttl_seconds: int = 900  # 15 phút
    refresh_ttl_passenger_seconds: int = 30 * 86400  # 30 ngày
    refresh_ttl_staff_app_seconds: int = 30 * 86400  # 30 ngày
    refresh_ttl_pos_counter_seconds: int = 12 * 3600  # tối đa 12 giờ
    refresh_ttl_admin_seconds: int = 8 * 3600  # 8 giờ
    trusted_browser_ttl_seconds: int = 30 * 86400  # 30 ngày nhớ trình duyệt Web Admin

    # OTP
    otp_ttl_seconds: int = 300
    otp_max_attempts: int = 5
    dev_otp_token: str = ""

    # Nạp tiền & cổng giả lập (BE02)
    topup_suggested_amounts: str = "20000,50000,100000,200000"
    mock_gateway_settle_seconds: int = 2
    topup_max_amount: int = 10_000_000  # trần kỹ thuật mỗi lệnh nạp, đồng

    # Soát vé, đồng bộ offline & đóng ca cưỡng bức (BE03, BE04)
    qr_max_skew_seconds: int = 90
    qr_refresh_seconds: int = 30
    force_close_recent_contact_minutes: int = 15
    # Xe hỏng, việc khác chưa ai nhận quá hạn này thì Trung tâm mới báo; khẩn cấp báo ngay (sos-incident)
    sos_escalate_seconds: int = 120
    vehicle_transfer_window_hours: int = 3  # tìm chuyến sự cố trước lượt chuyển xe
    online_late_grace_seconds: int = 5  # ngưỡng lượt ONLINE đến muộn -> ghi nợ thay vì từ chối
    card_clone_window_minutes: int = 10  # khoảng quẹt cùng thẻ trên 2 xe nghi sao chép
    card_clone_max_speed_kmh: float = 120.0  # tốc độ di chuyển tối đa coi là hợp lý giữa 2 lượt quét thẻ
    card_clone_min_distance_m: float = 500.0  # khoảng cách tối thiểu trước khi tự động khóa do nghi sao chép
    shift_overdue_hours: int = 12  # ca CLOSED chờ nộp tiền quá thời gian này đánh dấu overdue
    revoked_sync_token_ttl_seconds: int = 300  # token gửi nốt hàng đợi cho máy bị thu hồi

    # Đường đi bộ theo phố (OSRM nội bộ); để trống thì app chỉ hướng thẳng
    osrm_url: str = ""
    osrm_timeout_seconds: float = 1.5

    # Lưu tệp ảnh (volume Docker)
    uploads_dir: str = "/app/uploads"
    concession_document_max_bytes: int = 5 * 1024 * 1024

    # CORS cho Vite dev server
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Proxy tin cậy (nginx nội bộ Docker) để đọc X-Real-IP / X-Forwarded-For
    trusted_proxy_cidrs: str = "127.0.0.1/32,::1/128,172.16.0.0/12,10.0.0.0/8"

    @property
    def is_dev(self) -> bool:
        return self.app_env.strip().lower() == "dev"

    @property
    def mock_services(self) -> bool:
        """Bản dev và demo: không có SMS, cổng thanh toán thật."""
        return self.app_env.strip().lower() in ("dev", "demo")

    def check_secrets(self) -> None:
        """Ngoài dev thì bắt buộc đặt đủ khóa; chỉ nêu tên biến, không in giá trị."""
        if self.is_dev:
            return
        missing = [
            name.upper()
            for name in ("jwt_secret_key", "hmac_enc_key", "cccd_hash_key", "device_cert_private_key")
            if not getattr(self, name).strip()
            or getattr(self, name) == type(self).model_fields[name].default != ""
        ]
        if missing:
            raise RuntimeError(f"Từ chối khởi động: thiếu hoặc còn mặc định {', '.join(missing)}.")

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
