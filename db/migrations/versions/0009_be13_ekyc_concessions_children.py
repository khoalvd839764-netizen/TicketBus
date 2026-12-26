"""Các bảng phục vụ BE13: hồ sơ HSSV và mã QR trẻ em đi một mình.

Revision ID: 0009_be13_ekyc_children
Revises: 0008_be07_fare_exit_passes
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0009_be13_ekyc_children"
down_revision: Union[str, None] = "0008_be07_fare_exit_passes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        -- Hồ sơ ưu đãi HSSV (kiểm soát 2 người: người duyệt khác người tiếp nhận)
        CREATE TABLE card_applications (
            id            uuid PRIMARY KEY,
            user_id       uuid        NOT NULL REFERENCES users(id),
            kind          text        NOT NULL CHECK (kind IN ('STUDENT')),
            school        text        NOT NULL,
            school_year   text        NOT NULL,
            document_url  text        NOT NULL,
            received_by   uuid REFERENCES users(id),
            reviewed_by   uuid REFERENCES users(id),
            status        text        NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'APPROVED', 'REJECTED')),
            reject_reason text,
            created_at    timestamptz NOT NULL DEFAULT now(),
            reviewed_at   timestamptz,
            CHECK (reviewed_by IS NULL OR received_by IS NULL OR reviewed_by <> received_by),
            CHECK (reviewed_by IS NULL OR reviewed_by <> user_id),
            CHECK (status <> 'REJECTED' OR (reject_reason IS NOT NULL AND length(btrim(reject_reason)) > 0))
        );
        CREATE INDEX idx_card_applications_user_id ON card_applications (user_id, created_at DESC);
        CREATE INDEX idx_card_applications_status ON card_applications (status, created_at ASC);

        -- Mã QR in cho trẻ từ 6 đến dưới 16 tuổi đi một mình
        CREATE TABLE child_passes (
            id               uuid PRIMARY KEY,
            guardian_user_id uuid    NOT NULL REFERENCES users(id),
            display_name     text    NOT NULL,
            birth_date       date    NOT NULL,
            qr_version       integer NOT NULL DEFAULT 1 CHECK (qr_version >= 1),
            status           text    NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'LOCKED', 'EXPIRED')),
            valid_until      date    NOT NULL
        );
        CREATE INDEX idx_child_passes_guardian ON child_passes (guardian_user_id);

        -- Bổ sung cột hoãn từ DB01 (cho phép NULL để giữ nguyên dữ liệu mốc 1)
        ALTER TABLE scan_logs
            ADD COLUMN IF NOT EXISTS child_pass_id uuid REFERENCES child_passes(id);

        -- Lượt trẻ em POS đã cho lên nhưng không thu được tiền
        ALTER TABLE scan_logs DROP CONSTRAINT IF EXISTS scan_logs_loss_reason_check;
        ALTER TABLE scan_logs ADD CONSTRAINT scan_logs_loss_reason_check CHECK (
            loss_reason IS NULL OR loss_reason IN (
                'UNKNOWN_CARD', 'DELETED_ACCOUNT', 'CARD_LOCKED', 'CHILD_OVER_LIMIT', 'DEVICE_REVOKED',
                'CHILD_CODE_INVALID', 'CHILD_CODE_EXPIRED', 'COMPANION_OVER_LIMIT', 'PARENT_SCAN_NOT_FOUND'));

        -- Phân quyền
        GRANT SELECT, INSERT, UPDATE ON card_applications, child_passes TO tb_app;
        GRANT SELECT ON child_passes TO tb_report;
        -- tb_report không cần xem đường dẫn ảnh giấy tờ HSSV
        GRANT SELECT (
            id, user_id, kind, school, school_year,
            received_by, reviewed_by, status, reject_reason, created_at, reviewed_at
        ) ON card_applications TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE scan_logs SET loss_reason = 'CHILD_OVER_LIMIT'
        WHERE loss_reason IN ('CHILD_CODE_INVALID', 'CHILD_CODE_EXPIRED', 'COMPANION_OVER_LIMIT', 'PARENT_SCAN_NOT_FOUND');
        ALTER TABLE scan_logs DROP CONSTRAINT IF EXISTS scan_logs_loss_reason_check;
        ALTER TABLE scan_logs ADD CONSTRAINT scan_logs_loss_reason_check CHECK (
            loss_reason IS NULL OR loss_reason IN (
                'UNKNOWN_CARD', 'DELETED_ACCOUNT', 'CARD_LOCKED', 'CHILD_OVER_LIMIT', 'DEVICE_REVOKED'));

        ALTER TABLE scan_logs
            DROP COLUMN IF EXISTS child_pass_id;

        DROP TABLE IF EXISTS
            child_passes,
            card_applications
        CASCADE;
        """
    )
