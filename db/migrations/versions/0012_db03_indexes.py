"""DB03: thêm chỉ mục tối ưu số dư ví, kiểm trùng lượt, lịch sử khách, đối soát ca, v_ride_fares và recalc_week_scans.

Revision ID: 0012_db03_indexes
Revises: 0011_be08_change_complaints
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0012_db03_indexes"
down_revision: Union[str, None] = "0011_be08_change_complaints"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS idx_wallet_transactions_wallet_id
            ON wallet_transactions (wallet_id) INCLUDE (amount);

        CREATE INDEX IF NOT EXISTS idx_scan_logs_trip_user_tap
            ON scan_logs (trip_id, user_id, tap);

        CREATE INDEX IF NOT EXISTS idx_scan_logs_user_scanned_at
            ON scan_logs (user_id, scanned_at DESC, id DESC);

        CREATE INDEX IF NOT EXISTS idx_scan_logs_user_boarding_recalc
            ON scan_logs (user_id, scanned_at ASC, id ASC)
            WHERE tap = 'ON' AND pos_result = 'GREEN' AND method IN ('QR', 'NFC');

        CREATE INDEX IF NOT EXISTS idx_trips_shift_id
            ON trips (shift_id);

        CREATE INDEX IF NOT EXISTS idx_blacklist_active_target
            ON blacklist (target_type, target_id)
            WHERE removed_at IS NULL;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS idx_blacklist_active_target;
        DROP INDEX IF EXISTS idx_trips_shift_id;
        DROP INDEX IF EXISTS idx_scan_logs_user_boarding_recalc;
        DROP INDEX IF EXISTS idx_scan_logs_user_scanned_at;
        DROP INDEX IF EXISTS idx_scan_logs_trip_user_tap;
        DROP INDEX IF EXISTS idx_wallet_transactions_wallet_id;
        """
    )
