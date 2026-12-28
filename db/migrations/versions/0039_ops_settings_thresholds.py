"""Cập nhật ngưỡng phân ca mặc định trong ops_settings (giữ giá trị quản lý đã lưu)."""
from __future__ import annotations

from alembic import op

revision = "0039_ops_settings_thresholds"
down_revision = "0038_trusted_browsers"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        INSERT INTO ops_settings (key, value) VALUES
            ('MAX_WORK_HOURS_WEEK', '48'),
            ('MAX_DRIVING_CONTINUOUS_HOURS', '4')
        ON CONFLICT (key) DO NOTHING;

        -- Chỉ nâng mặc định nghỉ giữa ca 10 -> 12 khi quản lý chưa từng lưu cấu hình ops_settings
        UPDATE ops_settings
        SET value = '12'
        WHERE key = 'MIN_REST_HOURS'
          AND value = '10'
          AND NOT EXISTS (
              SELECT 1 FROM audit_logs WHERE action = 'OPS_SETTINGS_UPDATE'
          );
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DELETE FROM ops_settings
        WHERE key IN ('MAX_WORK_HOURS_WEEK', 'MAX_DRIVING_CONTINUOUS_HOURS');

        UPDATE ops_settings
        SET value = '10'
        WHERE key = 'MIN_REST_HOURS'
          AND value = '12'
          AND NOT EXISTS (
              SELECT 1 FROM audit_logs WHERE action = 'OPS_SETTINGS_UPDATE'
          );
        """
    )
