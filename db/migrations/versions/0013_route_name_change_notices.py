"""Tên tuyến theo ngày hiệu lực và thông báo thay đổi tuyến, giá (change-approval).

Revision ID: 0013_change_notices
Revises: 0012_db03_indexes
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0013_change_notices"
down_revision: Union[str, None] = "0012_db03_indexes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # tb_app, tb_report đã có quyền theo bảng nên cột mới không cần GRANT thêm
    op.execute(
        """
        ALTER TABLE route_versions ADD COLUMN name text;
        ALTER TABLE change_requests ADD COLUMN notice jsonb, ADD COLUMN reminded_at timestamptz;

        -- Mỗi người một thông báo mỗi đợt, mỗi vai (khách, nhân viên)
        CREATE UNIQUE INDEX uq_notifications_change
            ON notifications (user_id, (data->>'change_request_id'), (data->>'phase'), (data->>'audience'))
            WHERE data->>'change_request_id' IS NOT NULL;

        -- Lượt lên xe 30 ngày gần nhất, để tìm người nhận thay đổi chung
        CREATE INDEX idx_scan_logs_boarding_time
            ON scan_logs (scanned_at) INCLUDE (user_id, card_id, child_pass_id)
            WHERE tap = 'ON' AND pos_result = 'GREEN';
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS idx_scan_logs_boarding_time;
        DROP INDEX IF EXISTS uq_notifications_change;
        ALTER TABLE change_requests DROP COLUMN IF EXISTS notice, DROP COLUMN IF EXISTS reminded_at;
        ALTER TABLE route_versions DROP COLUMN IF EXISTS name;
        """
    )
