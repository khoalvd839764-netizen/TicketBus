"""Ngày phát thẻ cho physical_cards (khung AC7).

Revision ID: 0007_card_issued_at
Revises: 0006_be05_reconcile_loss
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0007_card_issued_at"
down_revision: Union[str, None] = "0006_be05_reconcile_loss"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Thẻ có sẵn không rõ ngày phát nên để trống; thẻ mới tự lấy giờ tạo
    op.execute("ALTER TABLE physical_cards ADD COLUMN issued_at timestamptz")
    op.execute("ALTER TABLE physical_cards ALTER COLUMN issued_at SET DEFAULT now()")


def downgrade() -> None:
    op.execute("ALTER TABLE physical_cards DROP COLUMN IF EXISTS issued_at")
