"""Báo động SOS từ POS tới Quản lý đơn vị."""

from alembic import op

revision = "0025_incidents"
down_revision = "0024_concession_since"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # trip_id không đặt khóa ngoại: chuyến có thể còn nằm trong hàng đợi của máy
    op.execute(
        """
        CREATE TABLE incidents (
            id              uuid PRIMARY KEY,
            company_id      uuid NOT NULL REFERENCES transport_companies(id),
            shift_id        uuid NOT NULL REFERENCES shifts(id),
            trip_id         uuid,
            user_id         uuid NOT NULL REFERENCES users(id),
            device_id       uuid NOT NULL REFERENCES devices(id),
            route_id        uuid NOT NULL REFERENCES routes(id),
            vehicle_plate   text,
            kind            text NOT NULL CHECK (kind IN ('UNSPECIFIED', 'ASSAULT', 'MEDICAL', 'FIRE', 'ACCIDENT', 'BREAKDOWN', 'OTHER')),
            lat             double precision,
            lng             double precision,
            pressed_at      timestamptz NOT NULL,
            received_at     timestamptz NOT NULL DEFAULT now(),
            status          text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'ACKNOWLEDGED', 'RESOLVED')),
            false_alarm     boolean NOT NULL DEFAULT false,
            acked_by        uuid REFERENCES users(id),
            acked_at        timestamptz,
            resolved_by     uuid REFERENCES users(id),
            resolved_at     timestamptz,
            resolution_note text
        );
        CREATE INDEX idx_incidents_open ON incidents (company_id, received_at) WHERE status <> 'RESOLVED';
        GRANT SELECT, INSERT, UPDATE ON incidents TO tb_app;
        GRANT SELECT ON incidents TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE incidents")
