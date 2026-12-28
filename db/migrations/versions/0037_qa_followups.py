"""Lịch chạy giờ chính xác, tạm khóa và nhật ký máy, lịch sử đăng nhập, ảnh đính kèm dùng chung."""
from __future__ import annotations

from alembic import op

revision = "0037_qa_followups"
down_revision = "0036_center_split_ops_referrals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # -- [A] lịch chạy: bắt đầu
    # -- [A] lịch chạy: kết thúc
    # -- [B] thiết bị, đăng nhập: bắt đầu
    op.execute(
        """
        -- BUG-025: lưu IP phiên đăng nhập và nhật ký đăng nhập thất bại (chỉ khi khớp tài khoản có sẵn)
        ALTER TABLE sessions
            ADD COLUMN ip_address inet;

        CREATE TABLE login_attempts (
            id           uuid PRIMARY KEY,
            user_id      uuid NOT NULL REFERENCES users(id),
            client       text NOT NULL CHECK (client IN ('pos', 'counter', 'staff', 'admin')),
            reason       text NOT NULL CHECK (reason IN (
                'WRONG_PASSWORD',
                'WRONG_OTP',
                'ACCOUNT_NOT_ACTIVE',
                'CLIENT_ROLE_MISMATCH',
                'COMPANY_MISMATCH',
                'COMPANY_SUSPENDED',
                'COMPANY_NOT_ACTIVE',
                'DEVICE_REJECTED',
                'DEVICE_REVOKED',
                'DEVICE_SUSPENDED',
                'DEVICE_KIND_MISMATCH',
                'NO_SHIFT_TODAY',
                'IT_REQUIRED'
            )),
            ip_address   inet,
            device_label text,
            created_at   timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX idx_login_attempts_user_created ON login_attempts (user_id, created_at DESC);
        -- Chỉ thêm, không sửa/xóa; tb_report không được đọc
        GRANT SELECT, INSERT ON login_attempts TO tb_app;

        -- BUG-027: trạng thái tạm khóa thiết bị (SUSPENDED) và mốc suspended_at tách khỏi revoked_at
        -- BUG-028: blacklist_version và độ lệch đồng hồ gần nhất trên thiết bị
        ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_status_check;
        ALTER TABLE devices
            ADD CONSTRAINT devices_status_check
            CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'REVOKED'));

        ALTER TABLE devices
            ADD COLUMN suspended_at      timestamptz,
            ADD COLUMN blacklist_version bigint CHECK (blacklist_version >= 0),
            ADD COLUMN clock_offset_ms   bigint;
        """
    )
    # -- [B] thiết bị, đăng nhập: kết thúc
    # -- [C] ảnh đính kèm: bắt đầu
    op.execute(
        """
        CREATE TABLE record_attachments (
            id           uuid PRIMARY KEY,
            entity_type  text NOT NULL,
            entity_id    uuid NOT NULL,
            storage_key  text NOT NULL,
            content_type text NOT NULL,
            byte_size    integer NOT NULL,
            uploaded_by  uuid NOT NULL REFERENCES users(id),
            created_at   timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT ck_record_attachments_entity_type CHECK (
                entity_type IN ('SUPPORT_TICKET', 'SUPPORT_TICKET_MESSAGE', 'COMPLAINT', 'STAFF_ABSENCE')
            ),
            CONSTRAINT ck_record_attachments_content_type CHECK (
                content_type IN ('image/jpeg', 'image/png', 'image/webp')
            ),
            CONSTRAINT ck_record_attachments_byte_size CHECK (byte_size > 0)
        );
        CREATE INDEX ix_record_attachments_entity
            ON record_attachments (entity_type, entity_id, created_at, id);
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tb_app') THEN
                GRANT SELECT, INSERT ON TABLE record_attachments TO tb_app;
            END IF;
        END $$;
        """
    )
    # -- [C] ảnh đính kèm: kết thúc
    # -- [D] tài khoản khách, quầy: bắt đầu
    # -- [D] tài khoản khách, quầy: kết thúc
    # -- [E] báo cáo, quản trị: bắt đầu
    # -- [E] báo cáo, quản trị: kết thúc
    pass


def downgrade() -> None:
    # Hạ theo thứ tự ngược lại
    # -- [E] hạ: bắt đầu
    # -- [E] hạ: kết thúc
    # -- [D] hạ: bắt đầu
    # -- [D] hạ: kết thúc
    # -- [C] hạ: bắt đầu
    op.execute(
        """
        DROP INDEX IF EXISTS ix_record_attachments_entity;
        DROP TABLE IF EXISTS record_attachments;
        """
    )
    # -- [C] hạ: kết thúc
    # -- [B] hạ: bắt đầu
    op.execute(
        """
        ALTER TABLE devices
            DROP COLUMN IF EXISTS clock_offset_ms,
            DROP COLUMN IF EXISTS blacklist_version,
            DROP COLUMN IF EXISTS suspended_at;

        ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_status_check;
        ALTER TABLE devices
            ADD CONSTRAINT devices_status_check
            CHECK (status IN ('PENDING', 'ACTIVE', 'REJECTED', 'REVOKED'));

        DROP TABLE IF EXISTS login_attempts;

        ALTER TABLE sessions
            DROP COLUMN IF EXISTS ip_address;
        """
    )
    # -- [B] hạ: kết thúc
    # -- [A] hạ: bắt đầu
    # -- [A] hạ: kết thúc
    pass
