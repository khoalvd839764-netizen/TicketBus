"""BE14: tín hiệu khách bấm xuống xe, để POS kêu báo (exit-confirm.md, mục Báo lên POS)."""
from __future__ import annotations

from alembic import op

revision = "0019_be14_exit_signals"
down_revision = "0018_exit_unique_otp_ops"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE exit_signals (
            id           uuid PRIMARY KEY,
            scan_on_id   uuid        NOT NULL REFERENCES scan_logs(id),
            trip_id      uuid        NOT NULL REFERENCES trips(id),
            stop_seq     integer,
            created_at   timestamptz NOT NULL DEFAULT now(),
            delivered_at timestamptz,
            -- Mỗi lượt lên chỉ báo một lần, kể cả khi hai yêu cầu tới cùng lúc
            CONSTRAINT uq_exit_signals_scan_on UNIQUE (scan_on_id)
        );
        CREATE INDEX idx_exit_signals_trip_time ON exit_signals (trip_id, created_at);
        CREATE INDEX idx_exit_signals_created ON exit_signals (created_at);

        GRANT SELECT, INSERT, DELETE ON exit_signals TO tb_app;
        GRANT UPDATE (delivered_at) ON exit_signals TO tb_app;
        GRANT SELECT ON exit_signals TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS exit_signals")
