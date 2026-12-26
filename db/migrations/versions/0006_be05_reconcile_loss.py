"""Bổ sung DEVICE_REVOKED cho scan_logs.loss_reason và các cột đối soát cho shifts (BE05).

Revision ID: 0006_be05_reconcile_loss
Revises: 0005_be04_event_shift_null
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0006_be05_reconcile_loss"
down_revision: Union[str, None] = "0005_be04_event_shift_null"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE scan_logs
            DROP CONSTRAINT IF EXISTS scan_logs_loss_reason_check;

        ALTER TABLE scan_logs
            ADD CONSTRAINT scan_logs_loss_reason_check CHECK (
                loss_reason IS NULL OR loss_reason IN (
                    'UNKNOWN_CARD', 'DELETED_ACCOUNT', 'CARD_LOCKED',
                    'CHILD_OVER_LIMIT', 'DEVICE_REVOKED'
                )
            );

        ALTER TABLE shifts
            ADD COLUMN received_at   timestamptz,
            ADD COLUMN received_note text,
            ADD COLUMN resolved_at   timestamptz,
            ADD COLUMN reprint_count integer CHECK (reprint_count IS NULL OR reprint_count >= 0);
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE shifts
            DROP COLUMN IF EXISTS reprint_count,
            DROP COLUMN IF EXISTS resolved_at,
            DROP COLUMN IF EXISTS received_note,
            DROP COLUMN IF EXISTS received_at;

        ALTER TABLE scan_logs
            DROP CONSTRAINT IF EXISTS scan_logs_loss_reason_check;

        ALTER TABLE scan_logs
            ADD CONSTRAINT scan_logs_loss_reason_check CHECK (
                loss_reason IS NULL OR loss_reason IN (
                    'UNKNOWN_CARD', 'DELETED_ACCOUNT', 'CARD_LOCKED', 'CHILD_OVER_LIMIT'
                )
            );
        """
    )
