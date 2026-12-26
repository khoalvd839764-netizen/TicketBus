"""BE09: lịch chạy, chuyến dự kiến, đơn nghỉ, đơn giá lương, cấu hình vận hành, hỗ trợ, độ đông.

Revision ID: 0014_be09_ops_tables
Revises: 0013_change_notices
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0014_be09_ops_tables"
down_revision: Union[str, None] = "0013_change_notices"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE timetables (
            id            uuid PRIMARY KEY,
            route_id      uuid NOT NULL REFERENCES routes(id),
            direction     text NOT NULL CHECK (direction IN ('OUT', 'BACK')),
            day_type      text NOT NULL CHECK (day_type IN ('WEEKDAY', 'SATURDAY', 'SUNDAY_HOLIDAY')),
            mode          text NOT NULL CHECK (mode IN ('HEADWAY', 'LIST')),
            headway_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
            valid_from    date NOT NULL,
            valid_to      date,
            CONSTRAINT ck_timetables_valid CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );
        CREATE INDEX idx_timetables_route_day ON timetables (route_id, day_type, direction, valid_from DESC);

        CREATE TABLE planned_trips (
            id             uuid PRIMARY KEY,
            timetable_id   uuid NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
            departure_time time NOT NULL,
            arrival_time   time NOT NULL
        );
        CREATE INDEX idx_planned_trips_tt ON planned_trips (timetable_id, departure_time);

        CREATE TABLE shift_assignment_trips (
            shift_assignment_id uuid NOT NULL REFERENCES shift_assignments(id) ON DELETE CASCADE,
            planned_trip_id     uuid NOT NULL REFERENCES planned_trips(id) ON DELETE CASCADE,
            PRIMARY KEY (shift_assignment_id, planned_trip_id)
        );
        CREATE INDEX idx_sat_planned_trip ON shift_assignment_trips (planned_trip_id);

        CREATE OR REPLACE FUNCTION tb_check_planned_trip_single_shift()
        RETURNS TRIGGER AS $$
        DECLARE
            v_work_date date;
            v_status text;
            v_conflict integer;
        BEGIN
            SELECT work_date, status INTO v_work_date, v_status
            FROM shift_assignments WHERE id = NEW.shift_assignment_id;
            IF v_status = 'CANCELLED' THEN
                RETURN NEW;
            END IF;
            SELECT COUNT(*) INTO v_conflict
            FROM shift_assignment_trips sat
            JOIN shift_assignments sa ON sa.id = sat.shift_assignment_id
            WHERE sat.planned_trip_id = NEW.planned_trip_id
              AND sa.work_date = v_work_date
              AND sa.status <> 'CANCELLED'
              AND sat.shift_assignment_id <> NEW.shift_assignment_id;
            IF v_conflict > 0 THEN
                RAISE EXCEPTION 'Mỗi chuyến dự kiến chỉ thuộc đúng một ca trong ngày'
                    USING ERRCODE = '23505';
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE TRIGGER trg_sat_single_shift
            BEFORE INSERT OR UPDATE ON shift_assignment_trips
            FOR EACH ROW EXECUTE FUNCTION tb_check_planned_trip_single_shift();

        -- Cho phép sinh ca chưa gán người trước khi gán nhân viên ở AD2/AD9
        ALTER TABLE shift_assignments ALTER COLUMN user_id DROP NOT NULL;

        -- Ghép chuyến thực tế với chuyến dự kiến
        ALTER TABLE trips ADD COLUMN planned_trip_id uuid REFERENCES planned_trips(id);
        CREATE INDEX idx_trips_planned_trip ON trips (planned_trip_id) WHERE planned_trip_id IS NOT NULL;

        CREATE TABLE staff_absences (
            id            uuid PRIMARY KEY,
            user_id       uuid NOT NULL REFERENCES users(id),
            company_id    uuid NOT NULL REFERENCES transport_companies(id),
            from_date     date NOT NULL,
            to_date       date NOT NULL,
            kind          text NOT NULL CHECK (kind IN ('ANNUAL', 'SICK', 'PERSONAL')),
            reason        text,
            urgent        boolean NOT NULL DEFAULT FALSE,
            status        text NOT NULL CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED')),
            reviewed_by   uuid REFERENCES users(id),
            reject_reason text,
            created_at    timestamptz NOT NULL DEFAULT now(),
            reviewed_at   timestamptz,
            CONSTRAINT ck_staff_absences_dates CHECK (to_date >= from_date),
            CONSTRAINT ck_staff_absences_reject CHECK (status <> 'REJECTED' OR (reject_reason IS NOT NULL AND btrim(reject_reason) <> ''))
        );
        CREATE INDEX idx_staff_absences_company_status ON staff_absences (company_id, status, created_at DESC);
        CREATE INDEX idx_staff_absences_user_dates ON staff_absences (user_id, from_date, to_date);

        CREATE TABLE pay_rates (
            id         uuid PRIMARY KEY,
            company_id uuid NOT NULL REFERENCES transport_companies(id),
            duty       text NOT NULL CHECK (duty IN ('DRIVER', 'ATTENDANT', 'CASHIER')),
            unit       text NOT NULL CHECK (unit IN ('TRIP', 'HOUR')),
            rate       integer NOT NULL CHECK (rate >= 0),
            valid_from date NOT NULL,
            valid_to   date,
            CONSTRAINT ck_pay_rates_valid CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );
        CREATE INDEX idx_pay_rates_company_duty ON pay_rates (company_id, duty, valid_from DESC);

        CREATE TABLE ops_settings (
            key   text PRIMARY KEY,
            value text NOT NULL
        );

        INSERT INTO ops_settings (key, value) VALUES
            ('MAX_WORK_HOURS_DAY', '10'),
            ('MIN_REST_HOURS', '10'),
            ('LEAVE_NOTICE_HOURS', '24'),
            ('TRIP_MATCH_MINUTES', '30')
        ON CONFLICT (key) DO NOTHING;

        CREATE TABLE support_tickets (
            id           uuid PRIMARY KEY,
            user_id      uuid NOT NULL REFERENCES users(id),
            company_id   uuid NOT NULL REFERENCES transport_companies(id),
            device_id    uuid REFERENCES devices(id),
            kind         text NOT NULL CHECK (kind IN ('ACCOUNT', 'DEVICE', 'NETWORK', 'OTHER')),
            description  text NOT NULL,
            during_shift boolean NOT NULL DEFAULT FALSE,
            status       text NOT NULL CHECK (status IN ('OPEN', 'IN_PROGRESS', 'WAITING_MANAGER', 'RESOLVED')),
            handled_by   uuid REFERENCES users(id),
            resolution   text,
            created_at   timestamptz NOT NULL DEFAULT now(),
            resolved_at  timestamptz,
            CONSTRAINT ck_support_tickets_resolved CHECK (status <> 'RESOLVED' OR (resolution IS NOT NULL AND btrim(resolution) <> ''))
        );
        CREATE INDEX idx_support_tickets_company_status ON support_tickets (company_id, status, during_shift DESC, created_at DESC);

        CREATE TABLE trip_occupancy (
            trip_id    uuid PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
            boarded    integer NOT NULL DEFAULT 0 CHECK (boarded >= 0),
            exited     integer NOT NULL DEFAULT 0 CHECK (exited >= 0),
            updated_at timestamptz NOT NULL DEFAULT now()
        );

        GRANT SELECT, INSERT, UPDATE, DELETE ON
            timetables, planned_trips, shift_assignment_trips,
            staff_absences, pay_rates, ops_settings, support_tickets, trip_occupancy
        TO tb_app;

        GRANT SELECT ON
            timetables, planned_trips, shift_assignment_trips,
            staff_absences, pay_rates, ops_settings, support_tickets, trip_occupancy
        TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS trip_occupancy;
        DROP TABLE IF EXISTS support_tickets;
        DROP TABLE IF EXISTS ops_settings;
        DROP TABLE IF EXISTS pay_rates;
        DROP TABLE IF EXISTS staff_absences;
        DROP INDEX IF EXISTS idx_trips_planned_trip;
        ALTER TABLE trips DROP COLUMN IF EXISTS planned_trip_id;
        DELETE FROM shift_assignments WHERE user_id IS NULL;
        ALTER TABLE shift_assignments ALTER COLUMN user_id SET NOT NULL;
        DROP TRIGGER IF EXISTS trg_sat_single_shift ON shift_assignment_trips;
        DROP FUNCTION IF EXISTS tb_check_planned_trip_single_shift();
        DROP TABLE IF EXISTS shift_assignment_trips;
        DROP TABLE IF EXISTS planned_trips;
        DROP TABLE IF EXISTS timetables;
        """
    )
