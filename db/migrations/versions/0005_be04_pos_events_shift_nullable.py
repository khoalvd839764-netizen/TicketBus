"""pos_events.shift_id được để trống: lưu cả sự kiện bị từ chối vì ca lạ (BE04).

Revision ID: 0005_be04_event_shift_null
Revises: 0004_wave3_be02_be03
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0005_be04_event_shift_null"
down_revision: Union[str, None] = "0004_wave3_be02_be03"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE pos_events ALTER COLUMN shift_id DROP NOT NULL")


def downgrade() -> None:
    op.execute(
        """
        -- Bản cũ không lưu được sự kiện không có ca
        DELETE FROM pos_events WHERE shift_id IS NULL;
        ALTER TABLE pos_events ALTER COLUMN shift_id SET NOT NULL;
        """
    )
