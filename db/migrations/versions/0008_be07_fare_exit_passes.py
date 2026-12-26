"""Các bảng phục vụ BE07: bậc số trạm, khung giờ thấp điểm, vé kỳ, vị trí xe, đánh giá chuyến.

Revision ID: 0008_be07_fare_exit_passes
Revises: 0007_card_issued_at
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0008_be07_fare_exit_passes"
down_revision: Union[str, None] = "0007_card_issued_at"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        -- Bậc giá theo số trạm cho tuyến STOP_COUNT
        CREATE TABLE fare_stop_bands (
            id            uuid PRIMARY KEY,
            fare_group_id uuid    NOT NULL REFERENCES fare_groups(id),
            from_stops    integer NOT NULL CHECK (from_stops >= 1),
            to_stops      integer CHECK (to_stops IS NULL OR to_stops >= from_stops),
            fare          integer NOT NULL CHECK (fare >= 0),
            valid_from    date    NOT NULL,
            valid_to      date,
            CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );
        CREATE INDEX idx_fare_stop_bands_group_date
            ON fare_stop_bands (fare_group_id, valid_from, valid_to);

        -- Khung giờ thấp điểm
        CREATE TABLE time_bands (
            id               uuid PRIMARY KEY,
            start_time       time    NOT NULL,
            end_time         time    NOT NULL,
            discount_percent integer NOT NULL CHECK (discount_percent >= 0 AND discount_percent <= 100),
            valid_from       date    NOT NULL,
            valid_to         date,
            CHECK (end_time > start_time),
            CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );
        CREATE INDEX idx_time_bands_dates ON time_bands (valid_from, valid_to);

        -- Bảng giá vé kỳ
        CREATE TABLE pass_prices (
            id            uuid PRIMARY KEY,
            kind          text    NOT NULL CHECK (kind IN ('DAY', 'WEEK', 'MONTH_ROUTE', 'MONTH_ALL')),
            fare_group_id uuid REFERENCES fare_groups(id),
            price         integer NOT NULL CHECK (price >= 0),
            valid_from    date    NOT NULL,
            valid_to      date,
            CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );
        CREATE INDEX idx_pass_prices_kind_date ON pass_prices (kind, valid_from, valid_to);

        -- Vé kỳ hành khách đã mua
        CREATE TABLE passes (
            id              uuid PRIMARY KEY,
            user_id         uuid        NOT NULL REFERENCES users(id),
            kind            text        NOT NULL CHECK (kind IN ('DAY', 'WEEK', 'MONTH_ROUTE', 'MONTH_ALL')),
            price           integer     NOT NULL CHECK (price >= 0),
            purchased_at    timestamptz NOT NULL DEFAULT now(),
            activated_at    timestamptz,
            activate_before timestamptz NOT NULL,
            valid_until     timestamptz,
            fare_group_id   uuid REFERENCES fare_groups(id),
            cancelled_at    timestamptz,
            CHECK (NOT (activated_at IS NOT NULL AND cancelled_at IS NOT NULL))
        );
        CREATE INDEX idx_passes_user_id ON passes (user_id, purchased_at DESC);

        -- Tuyến áp dụng cho vé tháng 1 tuyến
        CREATE TABLE pass_routes (
            pass_id  uuid NOT NULL REFERENCES passes(id) ON DELETE CASCADE,
            route_id uuid NOT NULL REFERENCES routes(id),
            PRIMARY KEY (pass_id, route_id)
        );

        -- Vị trí xe phục vụ so sánh 3 vị trí khi xác nhận xuống xe
        CREATE TABLE vehicle_positions (
            id            uuid PRIMARY KEY,
            trip_id       uuid REFERENCES trips(id),
            device_id     uuid             NOT NULL REFERENCES devices(id),
            vehicle_plate text,
            lat           double precision NOT NULL,
            lng           double precision NOT NULL,
            accuracy_m    double precision,
            recorded_at   timestamptz      NOT NULL
        );
        CREATE INDEX idx_vehicle_positions_trip_time
            ON vehicle_positions (trip_id, recorded_at DESC);
        CREATE INDEX idx_vehicle_positions_plate_time
            ON vehicle_positions (vehicle_plate, recorded_at DESC);

        -- Đánh giá chuyến sau khi xuống (FE08)
        CREATE TABLE trip_ratings (
            scan_log_id uuid PRIMARY KEY REFERENCES scan_logs(id),
            crowd       text CHECK (crowd IS NULL OR crowd IN ('LOW', 'MEDIUM', 'HIGH')),
            stars       integer CHECK (stars IS NULL OR (stars >= 1 AND stars <= 5)),
            created_at  timestamptz NOT NULL DEFAULT now()
        );

        -- Bổ sung cột hoãn từ DB01 (đều cho phép NULL để giữ nguyên dữ liệu mốc 1)
        ALTER TABLE wallet_transactions
            ADD COLUMN IF NOT EXISTS pass_id uuid REFERENCES passes(id);

        ALTER TABLE scan_logs
            ADD COLUMN IF NOT EXISTS gps_check text CHECK (gps_check IS NULL OR gps_check IN ('THREE_WAY', 'PHONE_ONLY')),
            ADD COLUMN IF NOT EXISTS bus_distance_m integer CHECK (bus_distance_m IS NULL OR bus_distance_m >= 0),
            -- Giá xét trần (bước 1 sau ưu đãi đối tượng); dòng cũ NULL thì dùng fare_charged
            ADD COLUMN IF NOT EXISTS cap_fare integer CHECK (cap_fare IS NULL OR cap_fare >= 0),
            -- Ưu đãi đã áp lúc lên, dùng khi tính lại lúc xuống; dòng cũ NULL coi là NONE
            ADD COLUMN IF NOT EXISTS concession text CHECK (concession IS NULL OR concession IN ('NONE', 'ELDERLY', 'STUDENT'));

        -- Một lượt lên chỉ được hoàn một lần qua app
        CREATE UNIQUE INDEX uq_scan_logs_app_exit
            ON scan_logs (matched_on_id) WHERE tap = 'OFF' AND method = 'APP_GPS';

        ALTER TABLE review_flags DROP CONSTRAINT review_flags_kind_check;
        ALTER TABLE review_flags ADD CONSTRAINT review_flags_kind_check CHECK (kind IN (
            'CARD_TWO_BUSES', 'QR_TWO_BUSES', 'CCCD_TWO_BUSES', 'CHILD_TWO_BUSES', 'MANUAL_HIGH',
            'CHAIN_GAP', 'APP_REFUND_HIGH', 'STOP_MISMATCH', 'EXIT_NOT_ON_ROUTE', 'MOCK_LOCATION',
            'CHILD_OVER_LIMIT'));

        -- Chặn chồng khoảng ngày và chồng bậc số trạm trong cùng nhóm giá
        CREATE OR REPLACE FUNCTION tb_check_fare_stop_bands() RETURNS trigger AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM fare_stop_bands b
                WHERE b.id <> NEW.id
                  AND b.fare_group_id = NEW.fare_group_id
                  AND daterange(b.valid_from, COALESCE(b.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
                  AND int4range(b.from_stops, COALESCE(b.to_stops + 1, 2147483647), '[)')
                      && int4range(NEW.from_stops, COALESCE(NEW.to_stops + 1, 2147483647), '[)')
            ) THEN
                RAISE EXCEPTION 'Chồng bậc số trạm và ngày hiệu lực trong fare_stop_bands';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_fare_stop_bands_no_overlap
            BEFORE INSERT OR UPDATE ON fare_stop_bands
            FOR EACH ROW EXECUTE FUNCTION tb_check_fare_stop_bands();

        -- Chặn chồng khoảng ngày cho pass_prices theo (kind, fare_group_id)
        CREATE OR REPLACE FUNCTION tb_check_pass_prices() RETURNS trigger AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pass_prices p
                WHERE p.id <> NEW.id
                  AND p.kind = NEW.kind
                  AND COALESCE(p.fare_group_id, '00000000-0000-0000-0000-000000000000'::uuid)
                      = COALESCE(NEW.fare_group_id, '00000000-0000-0000-0000-000000000000'::uuid)
                  AND daterange(p.valid_from, COALESCE(p.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
            ) THEN
                RAISE EXCEPTION 'Chồng ngày hiệu lực trong pass_prices';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_pass_prices_no_overlap
            BEFORE INSERT OR UPDATE ON pass_prices
            FOR EACH ROW EXECUTE FUNCTION tb_check_pass_prices();

        -- Vé lẻ, giá niêm yết và giá thu khi lên của tuyến theo số trạm: bậc cao nhất đi được
        -- theo số trạm của chiều đang chạy (chiều chưa có trạm thì bậc cao nhất)
        CREATE OR REPLACE FUNCTION tb_reachable_fare(p_group uuid, p_route uuid, p_direction text, p_date date)
        RETURNS integer AS $$
            WITH r AS (
                SELECT CASE WHEN count(*) > 1 THEN max(seq) - min(seq) END AS reach
                FROM route_stops
                WHERE route_id = p_route AND direction = p_direction
                  AND valid_from <= p_date AND (valid_to IS NULL OR valid_to >= p_date)
            ), b AS (
                SELECT from_stops, fare FROM fare_stop_bands
                WHERE fare_group_id = p_group
                  AND valid_from <= p_date AND (valid_to IS NULL OR valid_to >= p_date)
            )
            SELECT COALESCE(
                (SELECT max(b.fare) FROM b, r WHERE r.reach IS NULL OR b.from_stops <= r.reach),
                (SELECT b.fare FROM b ORDER BY b.from_stops LIMIT 1))
        $$ LANGUAGE sql STABLE;

        -- Phân quyền
        GRANT EXECUTE ON FUNCTION tb_reachable_fare(uuid, uuid, text, date) TO tb_app, tb_report;
        GRANT SELECT, INSERT, UPDATE ON fare_stop_bands, time_bands, pass_prices, passes TO tb_app;
        GRANT SELECT, INSERT ON pass_routes, vehicle_positions, trip_ratings TO tb_app;
        GRANT SELECT ON fare_stop_bands, time_bands, pass_prices, passes, pass_routes, vehicle_positions, trip_ratings TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS uq_scan_logs_app_exit;

        DELETE FROM review_flags WHERE kind IN ('MOCK_LOCATION', 'CHILD_OVER_LIMIT');
        ALTER TABLE review_flags DROP CONSTRAINT review_flags_kind_check;
        ALTER TABLE review_flags ADD CONSTRAINT review_flags_kind_check CHECK (kind IN (
            'CARD_TWO_BUSES', 'QR_TWO_BUSES', 'CCCD_TWO_BUSES', 'CHILD_TWO_BUSES', 'MANUAL_HIGH',
            'CHAIN_GAP', 'APP_REFUND_HIGH', 'STOP_MISMATCH', 'EXIT_NOT_ON_ROUTE'));

        ALTER TABLE scan_logs
            DROP COLUMN IF EXISTS concession,
            DROP COLUMN IF EXISTS cap_fare,
            DROP COLUMN IF EXISTS bus_distance_m,
            DROP COLUMN IF EXISTS gps_check;

        ALTER TABLE wallet_transactions
            DROP COLUMN IF EXISTS pass_id;

        DROP TABLE IF EXISTS
            trip_ratings,
            vehicle_positions,
            pass_routes,
            passes,
            pass_prices,
            time_bands,
            fare_stop_bands
        CASCADE;

        DROP FUNCTION IF EXISTS tb_reachable_fare(uuid, uuid, text, date);
        DROP FUNCTION IF EXISTS tb_check_pass_prices();
        DROP FUNCTION IF EXISTS tb_check_fare_stop_bands();
        """
    )
