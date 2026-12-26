"""Khách ở trạm báo xe đón, POS của xe sắp tới thấy số khách chờ (docs/04-functions/pickup-request.md)."""
from __future__ import annotations

from alembic import op

revision = "0034_pickup_requests"
down_revision = "0033_ekyc_submitted_at"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE pickup_requests (
            id           uuid PRIMARY KEY,
            user_id      uuid        NOT NULL REFERENCES users(id),
            created_at   timestamptz NOT NULL DEFAULT now(),
            expires_at   timestamptz NOT NULL,
            closed_at    timestamptz,
            close_reason text,
            CONSTRAINT ck_pickup_close_reason CHECK (
                close_reason IN ('BOARDED', 'CANCELLED', 'LEFT_STOP', 'REPLACED', 'EXPIRED')
            ),
            CONSTRAINT ck_pickup_closed CHECK ((closed_at IS NULL) = (close_reason IS NULL))
        );
        -- Mỗi tài khoản tối đa một yêu cầu đang mở
        CREATE UNIQUE INDEX uq_pickup_requests_open ON pickup_requests (user_id) WHERE closed_at IS NULL;
        CREATE INDEX idx_pickup_requests_user_time ON pickup_requests (user_id, created_at);
        CREATE INDEX idx_pickup_requests_created ON pickup_requests (created_at);

        -- Các tuyến đi được từ trạm lên tới trạm xuống; line_no = 0 là tuyến khách đã chọn
        CREATE TABLE pickup_request_lines (
            request_id uuid    NOT NULL REFERENCES pickup_requests(id) ON DELETE CASCADE,
            line_no    integer NOT NULL,
            route_id   uuid    NOT NULL REFERENCES routes(id),
            direction  text    NOT NULL,
            stop_seq   integer NOT NULL,
            stop_name  text    NOT NULL,
            PRIMARY KEY (request_id, route_id, direction),
            CONSTRAINT ck_pickup_line_direction CHECK (direction IN ('OUT', 'BACK'))
        );
        CREATE INDEX idx_pickup_lines_route ON pickup_request_lines (route_id, direction, stop_seq);

        -- Xe chưa qua trạm còn cách mấy trạm, theo lần POS hỏi gần nhất
        CREATE TABLE pickup_request_buses (
            request_id uuid        NOT NULL REFERENCES pickup_requests(id) ON DELETE CASCADE,
            trip_id    uuid        NOT NULL REFERENCES trips(id),
            stops_away integer     NOT NULL,
            seen_at    timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (request_id, trip_id)
        );

        GRANT SELECT, INSERT, DELETE ON pickup_requests, pickup_request_lines, pickup_request_buses TO tb_app;
        GRANT UPDATE (closed_at, close_reason) ON pickup_requests TO tb_app;
        GRANT UPDATE (stops_away, seen_at) ON pickup_request_buses TO tb_app;
        GRANT SELECT ON pickup_requests, pickup_request_lines, pickup_request_buses TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS pickup_request_buses, pickup_request_lines, pickup_requests")
