"""Bổ sung bảng device_challenges và các cột phục vụ duyệt máy / đổi SĐT (BE01).

Revision ID: 0002_be01_devices_and_challenges
Revises: 0001_milestone1_tables
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0002_be01_devices_and_challenges"
down_revision: Union[str, None] = "0001_milestone1_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE device_challenges (
            id              uuid PRIMARY KEY,
            user_id         uuid REFERENCES users(id),
            client          text NOT NULL CHECK (client IN ('passenger', 'pos', 'counter', 'staff')),
            public_key_hash bytea NOT NULL,
            nonce           text NOT NULL UNIQUE,
            expires_at      timestamptz NOT NULL,
            used_at         timestamptz,
            created_at      timestamptz NOT NULL DEFAULT now()
        );

        CREATE INDEX idx_device_challenges_expires_at ON device_challenges (expires_at);

        ALTER TABLE devices
            ADD COLUMN pairing_code          text,
            ADD COLUMN attached_to           text,
            ADD COLUMN enrolled_by_user_id   uuid REFERENCES users(id),
            ADD COLUMN enrollment_expires_at timestamptz,
            ADD COLUMN enrollment_claimed_at timestamptz,
            ADD COLUMN approved_in_emergency boolean NOT NULL DEFAULT FALSE;

        ALTER TABLE users
            ADD COLUMN pending_phone_requested_at timestamptz;

        -- tb_app được đọc/ghi device_challenges; tb_report không được đọc
        GRANT SELECT, INSERT, UPDATE, DELETE ON device_challenges TO tb_app;

        -- Cập nhật quyền đọc cột cho tb_report (vẫn loại trừ password_hash và hmac_key_enc)
        GRANT SELECT (pending_phone_requested_at) ON users TO tb_report;
        GRANT SELECT (
            pairing_code, attached_to, enrolled_by_user_id,
            enrollment_expires_at, enrollment_claimed_at, approved_in_emergency
        ) ON devices TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            DROP COLUMN IF EXISTS pending_phone_requested_at;

        ALTER TABLE devices
            DROP COLUMN IF EXISTS approved_in_emergency,
            DROP COLUMN IF EXISTS enrollment_claimed_at,
            DROP COLUMN IF EXISTS enrollment_expires_at,
            DROP COLUMN IF EXISTS enrolled_by_user_id,
            DROP COLUMN IF EXISTS attached_to,
            DROP COLUMN IF EXISTS pairing_code;

        DROP TABLE IF EXISTS device_challenges;
        """
    )
