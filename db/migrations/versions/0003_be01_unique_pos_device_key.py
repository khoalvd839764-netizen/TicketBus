"""Một khóa công khai chỉ có một dòng máy nghiệp vụ còn hiệu lực (chặn đăng nhập song song).

Revision ID: 0003_unique_pos_device_key
Revises: 0002_be01_devices_and_challenges
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0003_unique_pos_device_key"
down_revision: Union[str, None] = "0002_be01_devices_and_challenges"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        -- Dữ liệu cũ có thể đã trùng: giữ dòng ACTIVE hoặc mới nhất, thu hồi các dòng còn lại
        WITH ranked AS (
            SELECT id, row_number() OVER (
                PARTITION BY public_key ORDER BY (status = 'ACTIVE') DESC, enrolled_at DESC, id
            ) AS n
            FROM devices
            WHERE kind IN ('POS', 'EXIT_READER', 'COUNTER') AND status <> 'REVOKED'
        ), revoked AS (
            UPDATE devices d
            SET status = 'REVOKED', revoked_at = now(), decision_note = 'Trùng khóa công khai',
                revoke_version = (SELECT COALESCE(MAX(revoke_version), 0) + 1 FROM devices)
            FROM ranked r
            WHERE d.id = r.id AND r.n > 1
            RETURNING d.id
        )
        UPDATE sessions SET revoked_at = now()
        WHERE device_id IN (SELECT id FROM revoked) AND revoked_at IS NULL;

        CREATE UNIQUE INDEX uq_devices_pos_public_key
            ON devices (public_key)
            WHERE kind IN ('POS', 'EXIT_READER', 'COUNTER') AND status <> 'REVOKED';
        """
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_devices_pos_public_key")
