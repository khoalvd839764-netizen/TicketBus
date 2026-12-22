"""Bổ sung idempotency cho payment_orders, slip_code cho shifts, event_hmac cho scan_logs và bảng pos_events (BE02, BE03).

Revision ID: 0004_wave3_be02_be03
Revises: 0003_unique_pos_device_key
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0004_wave3_be02_be03"
down_revision: Union[str, None] = "0003_unique_pos_device_key"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE payment_orders
            ADD COLUMN idempotency_key text,
            ADD COLUMN gateway_tx_id   text,
            ADD COLUMN failure_reason  text;

        CREATE UNIQUE INDEX uq_payment_orders_wallet_idem
            ON payment_orders (wallet_id, idempotency_key)
            WHERE idempotency_key IS NOT NULL;

        CREATE UNIQUE INDEX uq_payment_orders_gateway_tx
            ON payment_orders (gateway_tx_id)
            WHERE gateway_tx_id IS NOT NULL;

        ALTER TABLE shifts
            ADD COLUMN slip_code               text,
            ADD COLUMN force_close_reason_code text;

        CREATE UNIQUE INDEX uq_shifts_slip_code
            ON shifts (slip_code)
            WHERE slip_code IS NOT NULL;

        ALTER TABLE scan_logs
            ADD COLUMN event_hmac bytea;

        CREATE TABLE pos_events (
            event_id    uuid PRIMARY KEY,
            device_id   uuid NOT NULL REFERENCES devices(id),
            shift_id    uuid NOT NULL REFERENCES shifts(id),
            trip_id     uuid,
            seq         bigint NOT NULL,
            kind        text NOT NULL CHECK (kind IN ('SCAN', 'TRIP_START', 'TRIP_END')),
            payload     text NOT NULL,
            prev_hmac   bytea,
            hmac        bytea NOT NULL,
            result_json jsonb,
            status      text NOT NULL CHECK (status IN ('ACCEPTED', 'REJECTED')),
            reject_code text,
            occurred_at timestamptz NOT NULL,
            received_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE UNIQUE INDEX uq_pos_events_device_seq
            ON pos_events (device_id, seq);

        CREATE INDEX idx_pos_events_shift_id ON pos_events (shift_id);

        -- tb_app: pos_events chỉ thêm (idempotent, không UPDATE/DELETE)
        GRANT SELECT, INSERT ON pos_events TO tb_app;

        -- tb_report: chỉ đọc
        GRANT SELECT ON pos_events TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS pos_events;

        ALTER TABLE scan_logs
            DROP COLUMN IF EXISTS event_hmac;

        DROP INDEX IF EXISTS uq_shifts_slip_code;
        ALTER TABLE shifts
            DROP COLUMN IF EXISTS force_close_reason_code,
            DROP COLUMN IF EXISTS slip_code;

        DROP INDEX IF EXISTS uq_payment_orders_gateway_tx;
        DROP INDEX IF EXISTS uq_payment_orders_wallet_idem;
        ALTER TABLE payment_orders
            DROP COLUMN IF EXISTS failure_reason,
            DROP COLUMN IF EXISTS gateway_tx_id,
            DROP COLUMN IF EXISTS idempotency_key;
        """
    )
