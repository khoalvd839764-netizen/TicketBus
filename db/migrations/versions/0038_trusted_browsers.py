"""Trình duyệt đã nhớ của Web Admin: đăng nhập lại không phải nhập OTP trong 30 ngày."""
from __future__ import annotations

from alembic import op

revision = "0038_trusted_browsers"
down_revision = "0037_qa_followups"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE trusted_browsers (
            id             uuid PRIMARY KEY,
            user_id        uuid NOT NULL REFERENCES users(id),
            token_hash     bytea NOT NULL UNIQUE,
            device_label   text,
            ip_address     inet,
            created_at     timestamptz NOT NULL DEFAULT now(),
            last_used_at   timestamptz NOT NULL DEFAULT now(),
            expires_at     timestamptz NOT NULL,
            revoked_at     timestamptz,
            revoked_reason text,
            CONSTRAINT ck_trusted_browsers_expiry CHECK (expires_at > created_at)
        );
        CREATE INDEX ix_trusted_browsers_user_active ON trusted_browsers (user_id) WHERE revoked_at IS NULL;
        -- Không xóa dòng: thu hồi bằng revoked_at. tb_report không được đọc
        GRANT SELECT, INSERT, UPDATE ON trusted_browsers TO tb_app;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS trusted_browsers;")
