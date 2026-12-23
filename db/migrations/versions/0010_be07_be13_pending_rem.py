"""Thêm bảng pending_exit_requests (xuống xe khi lượt lên chưa đồng bộ) và expiry_reminders (chống gửi trùng nhắc hết hạn).

Revision ID: 0010_be07_be13_pending_rem
Revises: 0009_be13_ekyc_children
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0010_be07_be13_pending_rem"
down_revision: Union[str, None] = "0009_be13_ekyc_children"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE pending_exit_requests (
            exit_id            uuid PRIMARY KEY,
            user_id            uuid             NOT NULL REFERENCES users(id),
            device_id          uuid             NOT NULL REFERENCES devices(id),
            scan_on_id         uuid,
            lat1               double precision NOT NULL,
            lng1               double precision NOT NULL,
            accuracy1_m        double precision NOT NULL,
            measured_at1       timestamptz      NOT NULL,
            lat2               double precision NOT NULL,
            lng2               double precision NOT NULL,
            accuracy2_m        double precision NOT NULL,
            measured_at2       timestamptz      NOT NULL,
            is_mocked          boolean          NOT NULL DEFAULT FALSE,
            offline_samples    jsonb            NOT NULL DEFAULT '[]'::jsonb,
            signature          text,
            status             text             NOT NULL DEFAULT 'PENDING'
                               CHECK (status IN ('PENDING', 'MATCHED', 'REJECTED', 'EXPIRED')),
            result_json        jsonb,
            matched_scan_on_id uuid REFERENCES scan_logs(id),
            expires_at         timestamptz      NOT NULL,
            created_at         timestamptz      NOT NULL DEFAULT now(),
            processed_at       timestamptz
        );
        CREATE INDEX idx_pending_exit_user_status
            ON pending_exit_requests (user_id, status, expires_at);
        CREATE INDEX idx_pending_exit_scan_on
            ON pending_exit_requests (scan_on_id) WHERE scan_on_id IS NOT NULL;

        -- Ghi nhận đã gửi nhắc hết hạn để không gửi trùng
        CREATE TABLE expiry_reminders (
            user_id     uuid NOT NULL REFERENCES users(id),
            kind        text NOT NULL CHECK (kind IN ('STUDENT_EXPIRE', 'CHILD_EXPIRE')),
            target_id   uuid NOT NULL,
            expiry_date date NOT NULL,
            sent_at     timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (user_id, kind, target_id, expiry_date)
        );

        -- Cách tính hiện hành của lượt sau khi tính lại (scan_logs giữ nguyên bản ghi gốc)
        CREATE TABLE scan_fare_states (
            scan_log_id uuid PRIMARY KEY REFERENCES scan_logs(id),
            fare_rule   text        NOT NULL,
            cap_fare    integer CHECK (cap_fare IS NULL OR cap_fare >= 0),
            updated_at  timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_wallet_transactions_scan_log ON wallet_transactions (scan_log_id);
        CREATE INDEX IF NOT EXISTS idx_scan_logs_matched_on ON scan_logs (matched_on_id);

        -- Nguồn duy nhất của số đã thu (sổ cái) và cách tính hiện hành của mỗi lượt lên
        CREATE VIEW v_ride_fares AS
        SELECT sl.id AS scan_log_id,
               COALESCE(led.net, off_sl.fare_charged, sl.fare_charged) AS fare,
               COALESCE(st.fare_rule, off_sl.fare_rule_applied, sl.fare_rule_applied) AS fare_rule,
               CASE WHEN st.scan_log_id IS NOT NULL THEN st.cap_fare
                    ELSE COALESCE(off_sl.cap_fare, sl.cap_fare) END AS cap_fare
        FROM scan_logs sl
        LEFT JOIN scan_fare_states st ON st.scan_log_id = sl.id
        LEFT JOIN LATERAL (
            SELECT o.id, o.fare_charged, o.fare_rule_applied, o.cap_fare FROM scan_logs o
            WHERE o.matched_on_id = sl.id AND o.tap = 'OFF'
            ORDER BY o.scanned_at DESC LIMIT 1
        ) off_sl ON TRUE
        LEFT JOIN LATERAL (
            SELECT SUM(-w.amount)::integer AS net FROM wallet_transactions w
            WHERE (w.scan_log_id = sl.id OR w.scan_log_id = off_sl.id)
              AND w.type IN ('FARE', 'DEBT', 'FARE_ADJUST_REFUND', 'FARE_ADJUST_CHARGE')
        ) led ON TRUE
        WHERE sl.tap = 'ON';

        GRANT SELECT, INSERT, UPDATE ON scan_fare_states TO tb_app;
        GRANT SELECT ON v_ride_fares TO tb_app;
        GRANT SELECT ON scan_fare_states, v_ride_fares TO tb_report;

        GRANT SELECT, INSERT, UPDATE ON pending_exit_requests TO tb_app;
        GRANT SELECT, INSERT ON expiry_reminders TO tb_app;
        GRANT SELECT ON pending_exit_requests, expiry_reminders TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP VIEW IF EXISTS v_ride_fares;
        DROP TABLE IF EXISTS scan_fare_states;
        DROP INDEX IF EXISTS idx_scan_logs_matched_on;
        DROP INDEX IF EXISTS idx_wallet_transactions_scan_log;
        DROP TABLE IF EXISTS expiry_reminders;
        DROP TABLE IF EXISTS pending_exit_requests;
        """
    )
