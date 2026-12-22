"""Tạo 25 bảng mốc 1, ràng buộc nhiều cột và cấp quyền cho tb_app, tb_report.

Revision ID: 0001_milestone1_tables
Revises:
Create Date: 2026-12-22
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0001_milestone1_tables"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ------------------------------------------------------------------
    # Hàm trigger dùng chung cho ràng buộc khoảng ngày và khóa bản ghi hiệu lực
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE OR REPLACE FUNCTION tb_check_no_overlap_route_stops()
        RETURNS trigger AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM route_stops rs
                WHERE rs.route_id = NEW.route_id
                  AND rs.direction = NEW.direction
                  AND rs.seq = NEW.seq
                  AND NOT (
                      rs.route_id = OLD.route_id
                      AND rs.direction = OLD.direction
                      AND rs.seq = OLD.seq
                      AND rs.valid_from = OLD.valid_from
                  )
                  AND daterange(rs.valid_from, COALESCE(rs.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
            ) THEN
                RAISE EXCEPTION 'route_stops: khoảng ngày hiệu lực bị chồng nhau trên (% / % / %)',
                    NEW.route_id, NEW.direction, NEW.seq;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION tb_check_no_overlap_route_stops_ins()
        RETURNS trigger AS $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM route_stops rs
                WHERE rs.route_id = NEW.route_id
                  AND rs.direction = NEW.direction
                  AND rs.seq = NEW.seq
                  AND daterange(rs.valid_from, COALESCE(rs.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
            ) THEN
                RAISE EXCEPTION 'route_stops: khoảng ngày hiệu lực bị chồng nhau trên (% / % / %)',
                    NEW.route_id, NEW.direction, NEW.seq;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION tb_check_route_versions()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'UPDATE' AND OLD.valid_from <= CURRENT_DATE THEN
                IF NEW.route_id IS DISTINCT FROM OLD.route_id
                   OR NEW.fare_group_id IS DISTINCT FROM OLD.fare_group_id
                   OR NEW.fare_mode IS DISTINCT FROM OLD.fare_mode
                   OR NEW.exit_methods IS DISTINCT FROM OLD.exit_methods
                   OR NEW.valid_from IS DISTINCT FROM OLD.valid_from THEN
                    RAISE EXCEPTION 'route_versions: bản đã tới ngày hiệu lực chỉ được đóng valid_to';
                END IF;
            END IF;
            IF EXISTS (
                SELECT 1 FROM route_versions rv
                WHERE rv.route_id = NEW.route_id
                  AND rv.id <> NEW.id
                  AND daterange(rv.valid_from, COALESCE(rv.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
            ) THEN
                RAISE EXCEPTION 'route_versions: khoảng ngày hiệu lực bị chồng nhau cho tuyến %', NEW.route_id;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION tb_check_fare_group_prices()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'UPDATE' AND OLD.valid_from <= CURRENT_DATE THEN
                IF NEW.fare_group_id IS DISTINCT FROM OLD.fare_group_id
                   OR NEW.base_fare IS DISTINCT FROM OLD.base_fare
                   OR NEW.valid_from IS DISTINCT FROM OLD.valid_from THEN
                    RAISE EXCEPTION 'fare_group_prices: bản đã tới ngày hiệu lực chỉ được đóng valid_to';
                END IF;
            END IF;
            IF EXISTS (
                SELECT 1 FROM fare_group_prices fg
                WHERE fg.fare_group_id = NEW.fare_group_id
                  AND fg.id <> NEW.id
                  AND daterange(fg.valid_from, COALESCE(fg.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
            ) THEN
                RAISE EXCEPTION 'fare_group_prices: khoảng ngày hiệu lực bị chồng nhau cho nhóm %', NEW.fare_group_id;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION tb_check_fare_policies()
        RETURNS trigger AS $$
        BEGIN
            IF TG_OP = 'UPDATE' AND OLD.valid_from <= CURRENT_DATE THEN
                IF NEW.key IS DISTINCT FROM OLD.key
                   OR NEW.value IS DISTINCT FROM OLD.value
                   OR NEW.valid_from IS DISTINCT FROM OLD.valid_from THEN
                    RAISE EXCEPTION 'fare_policies: bản đã tới ngày hiệu lực chỉ được đóng valid_to';
                END IF;
            END IF;
            IF EXISTS (
                SELECT 1 FROM fare_policies fp
                WHERE fp.key = NEW.key
                  AND fp.id <> NEW.id
                  AND daterange(fp.valid_from, COALESCE(fp.valid_to, 'infinity'::date), '[]')
                      && daterange(NEW.valid_from, COALESCE(NEW.valid_to, 'infinity'::date), '[]')
            ) THEN
                RAISE EXCEPTION 'fare_policies: khoảng ngày hiệu lực bị chồng nhau cho key %', NEW.key;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE FUNCTION tb_check_pos_holder_overlap()
        RETURNS trigger AS $$
        BEGIN
            IF NEW.pos_holder = TRUE
               AND NEW.vehicle_plate IS NOT NULL
               AND NEW.status <> 'CANCELLED' THEN
                IF EXISTS (
                    SELECT 1 FROM shift_assignments sa
                    WHERE sa.id <> NEW.id
                      AND sa.vehicle_plate = NEW.vehicle_plate
                      AND sa.pos_holder = TRUE
                      AND sa.status <> 'CANCELLED'
                      AND tstzrange(sa.start_at, sa.end_at, '[)')
                          && tstzrange(NEW.start_at, NEW.end_at, '[)')
                ) THEN
                    RAISE EXCEPTION 'shift_assignments: xe % đã có pos_holder trong khung giờ này', NEW.vehicle_plate;
                END IF;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;
        """
    )

    # ------------------------------------------------------------------
    # 1. Đơn vị, người, thiết bị (identity + core audit_logs) — 8 bảng
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE TABLE transport_companies (
            id                   uuid PRIMARY KEY,
            name                 text NOT NULL,
            business_code        text NOT NULL UNIQUE,
            address              text NOT NULL,
            legal_representative text NOT NULL,
            license_no           text NOT NULL UNIQUE,
            license_issued_at    date NOT NULL,
            license_issuer       text NOT NULL,
            license_document_url text NOT NULL,
            status               text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'TERMINATED')),
            status_reason        text
        );

        CREATE TABLE users (
            id               uuid PRIMARY KEY,
            phone            text NOT NULL UNIQUE,
            username         text UNIQUE,
            password_hash    text,
            pending_phone    text,
            pending_phone_by uuid REFERENCES users(id),
            full_name        text,
            company_id       uuid REFERENCES transport_companies(id),
            cccd_hash        text UNIQUE,
            birth_year       integer,
            concession       text NOT NULL DEFAULT 'NONE' CHECK (concession IN ('NONE', 'ELDERLY', 'STUDENT')),
            concession_until date,
            ekyc_verified    boolean NOT NULL DEFAULT FALSE,
            status           text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'LOCKED', 'DELETED')),
            created_by       uuid REFERENCES users(id),
            approved_by      uuid REFERENCES users(id),
            created_at       timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT ck_users_approved_diff_creator
                CHECK (approved_by IS NULL OR created_by IS NULL OR approved_by <> created_by)
        );

        CREATE TABLE user_roles (
            user_id uuid NOT NULL REFERENCES users(id),
            role    text NOT NULL CHECK (role IN ('PASSENGER', 'CREW', 'CASHIER', 'MANAGER', 'IT', 'ADMIN')),
            scope   text,
            PRIMARY KEY (user_id, role),
            CONSTRAINT ck_user_roles_scope CHECK (
                (role = 'MANAGER' AND scope IN ('COMPANY', 'CENTER'))
                OR (role <> 'MANAGER' AND scope IS NULL)
            )
        );

        CREATE TABLE devices (
            id               uuid PRIMARY KEY,
            kind             text NOT NULL CHECK (kind IN ('PASSENGER_PHONE', 'POS', 'EXIT_READER', 'COUNTER', 'STAFF_PHONE')),
            name             text,
            status           text NOT NULL CHECK (status IN ('PENDING', 'ACTIVE', 'REJECTED', 'REVOKED')),
            approved_by      uuid REFERENCES users(id),
            approved_at      timestamptz,
            decision_note    text,
            enrolled_at      timestamptz NOT NULL DEFAULT now(),
            last_used_at     timestamptz,
            hmac_key_enc     bytea,
            user_id          uuid REFERENCES users(id),
            company_id       uuid REFERENCES transport_companies(id),
            vehicle_plate    text,
            counter_location text,
            public_key       bytea NOT NULL,
            cert_expires_at  timestamptz,
            revoked_at       timestamptz,
            suspicious       boolean NOT NULL DEFAULT FALSE,
            last_seq         bigint,
            last_hmac        bytea,
            revoke_version   bigint
        );

        CREATE UNIQUE INDEX uq_devices_active_exit_reader_plate
            ON devices (vehicle_plate)
            WHERE kind = 'EXIT_READER' AND status = 'ACTIVE' AND vehicle_plate IS NOT NULL;

        CREATE UNIQUE INDEX uq_devices_active_passenger_phone_user
            ON devices (user_id)
            WHERE kind = 'PASSENGER_PHONE' AND status = 'ACTIVE' AND user_id IS NOT NULL;

        CREATE TABLE sessions (
            id           uuid PRIMARY KEY,
            user_id      uuid NOT NULL REFERENCES users(id),
            device_id    uuid REFERENCES devices(id),
            client       text NOT NULL CHECK (client IN ('passenger', 'pos', 'counter', 'staff', 'admin')),
            device_label text,
            refresh_hash bytea,
            created_at   timestamptz NOT NULL DEFAULT now(),
            last_seen_at timestamptz NOT NULL DEFAULT now(),
            expires_at   timestamptz NOT NULL,
            revoked_at   timestamptz,
            revoked_by   uuid REFERENCES users(id)
        );

        CREATE INDEX idx_sessions_user_id ON sessions (user_id);

        CREATE TABLE otp_challenges (
            id         uuid PRIMARY KEY,
            user_id    uuid REFERENCES users(id),
            phone      text NOT NULL,
            purpose    text NOT NULL CHECK (purpose IN ('LOGIN', 'RESET_PASSWORD', 'CHANGE_DEVICE', 'REPORT_LOST')),
            code_hash  bytea NOT NULL,
            attempts   integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
            expires_at timestamptz NOT NULL,
            used_at    timestamptz
        );

        CREATE TABLE notifications (
            id         uuid PRIMARY KEY,
            user_id    uuid NOT NULL REFERENCES users(id),
            kind       text NOT NULL,
            title      text NOT NULL,
            body       text NOT NULL,
            data       jsonb,
            created_at timestamptz NOT NULL DEFAULT now(),
            read_at    timestamptz
        );

        CREATE TABLE audit_logs (
            id        uuid PRIMARY KEY,
            actor_id  uuid REFERENCES users(id),
            action    text NOT NULL,
            entity    text NOT NULL,
            entity_id uuid,
            before    jsonb,
            after     jsonb,
            reason    text,
            reference text,
            at        timestamptz NOT NULL DEFAULT now()
        );
        """
    )

    # ------------------------------------------------------------------
    # 2. Tuyến, trạm và nhóm giá (route_crowding + fare metadata) — 7 bảng
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE TABLE fare_groups (
            id   uuid PRIMARY KEY,
            name text NOT NULL UNIQUE
        );

        CREATE TABLE fare_group_prices (
            id            uuid PRIMARY KEY,
            fare_group_id uuid NOT NULL REFERENCES fare_groups(id),
            base_fare     integer NOT NULL CHECK (base_fare >= 0),
            valid_from    date NOT NULL,
            valid_to      date,
            CONSTRAINT ck_fare_group_prices_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );

        CREATE TRIGGER trg_fare_group_prices_check
            BEFORE INSERT OR UPDATE ON fare_group_prices
            FOR EACH ROW EXECUTE FUNCTION tb_check_fare_group_prices();

        CREATE TABLE fare_policies (
            id         uuid PRIMARY KEY,
            key        text NOT NULL,
            value      text NOT NULL,
            valid_from date NOT NULL,
            valid_to   date,
            CONSTRAINT ck_fare_policies_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );

        CREATE TRIGGER trg_fare_policies_check
            BEFORE INSERT OR UPDATE ON fare_policies
            FOR EACH ROW EXECUTE FUNCTION tb_check_fare_policies();

        CREATE TABLE routes (
            id                     uuid PRIMARY KEY,
            network                text NOT NULL,
            ref                    text NOT NULL,
            name                   text NOT NULL,
            company_id             uuid REFERENCES transport_companies(id),
            exit_methods_suspended text,
            CONSTRAINT uq_routes_network_ref UNIQUE (network, ref)
        );

        CREATE TABLE route_versions (
            id            uuid PRIMARY KEY,
            route_id      uuid NOT NULL REFERENCES routes(id),
            fare_group_id uuid NOT NULL REFERENCES fare_groups(id),
            fare_mode     text NOT NULL CHECK (fare_mode IN ('FLAT', 'STOP_COUNT')),
            exit_methods  text,
            valid_from    date NOT NULL,
            valid_to      date,
            CONSTRAINT ck_route_versions_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );

        CREATE TRIGGER trg_route_versions_check
            BEFORE INSERT OR UPDATE ON route_versions
            FOR EACH ROW EXECUTE FUNCTION tb_check_route_versions();

        CREATE TABLE stops (
            id     uuid PRIMARY KEY,
            osm_id text,
            name   text NOT NULL,
            lat    double precision NOT NULL,
            lng    double precision NOT NULL
        );

        CREATE UNIQUE INDEX uq_stops_osm_id ON stops (osm_id) WHERE osm_id IS NOT NULL;

        CREATE TABLE route_stops (
            route_id   uuid NOT NULL REFERENCES routes(id),
            stop_id    uuid NOT NULL REFERENCES stops(id),
            direction  text NOT NULL CHECK (direction IN ('OUT', 'BACK')),
            seq        integer NOT NULL CHECK (seq >= 1),
            valid_from date NOT NULL,
            valid_to   date,
            PRIMARY KEY (route_id, direction, seq, valid_from),
            CONSTRAINT ck_route_stops_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );

        CREATE TRIGGER trg_route_stops_no_overlap_ins
            BEFORE INSERT ON route_stops
            FOR EACH ROW EXECUTE FUNCTION tb_check_no_overlap_route_stops_ins();

        CREATE TRIGGER trg_route_stops_no_overlap_upd
            BEFORE UPDATE ON route_stops
            FOR EACH ROW EXECUTE FUNCTION tb_check_no_overlap_route_stops();
        """
    )

    # ------------------------------------------------------------------
    # 3. Vận hành, ca, chuyến, lượt quét — 6 bảng
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE TABLE shift_assignments (
            id               uuid PRIMARY KEY,
            user_id          uuid NOT NULL REFERENCES users(id),
            route_id         uuid REFERENCES routes(id),
            company_id       uuid NOT NULL REFERENCES transport_companies(id),
            vehicle_plate    text,
            work_date        date NOT NULL,
            role             text NOT NULL CHECK (role IN ('CREW', 'CASHIER')),
            duty             text CHECK (duty IS NULL OR duty IN ('DRIVER', 'ATTENDANT')),
            pos_holder       boolean NOT NULL DEFAULT FALSE,
            start_at         timestamptz NOT NULL,
            end_at           timestamptz NOT NULL,
            counter_location text,
            status           text NOT NULL CHECK (status IN ('DRAFT', 'PUBLISHED', 'OPEN', 'DONE', 'NEEDS_REPLACEMENT', 'CANCELLED')),
            override_reason  text,
            CONSTRAINT ck_shift_assignments_time CHECK (end_at > start_at),
            CONSTRAINT ck_shift_assignments_duty CHECK (
                (role = 'CREW' AND (duty IS NULL OR duty IN ('DRIVER', 'ATTENDANT')))
                OR (role = 'CASHIER' AND duty IS NULL)
            )
        );

        CREATE TRIGGER trg_shift_assignments_pos_holder
            BEFORE INSERT OR UPDATE ON shift_assignments
            FOR EACH ROW EXECUTE FUNCTION tb_check_pos_holder_overlap();

        CREATE TABLE shifts (
            id                   uuid PRIMARY KEY,
            user_id              uuid NOT NULL REFERENCES users(id),
            device_id            uuid NOT NULL REFERENCES devices(id),
            route_id             uuid REFERENCES routes(id),
            vehicle_plate        text,
            role                 text NOT NULL CHECK (role IN ('CREW', 'CASHIER')),
            company_id           uuid NOT NULL REFERENCES transport_companies(id),
            opened_at            timestamptz NOT NULL,
            closed_at            timestamptz,
            clock_offset_ms      integer NOT NULL DEFAULT 0,
            opening_cash         integer CHECK (opening_cash IS NULL OR opening_cash >= 0),
            cash_collected       integer CHECK (cash_collected IS NULL OR cash_collected >= 0),
            cash_received        integer CHECK (cash_received IS NULL OR cash_received >= 0),
            received_by          uuid REFERENCES users(id),
            shift_assignment_id  uuid NOT NULL REFERENCES shift_assignments(id),
            received_in_shift_id uuid REFERENCES shifts(id),
            resolved_by          uuid REFERENCES users(id),
            resolution           text CHECK (resolution IS NULL OR resolution IN ('PAID_BACK', 'MISCOUNT', 'COMPANY_BEARS')),
            discrepancy_reason   text,
            force_closed_by      uuid REFERENCES users(id),
            force_close_reason   text,
            status               text NOT NULL CHECK (status IN ('OPEN', 'CLOSED', 'RECONCILED', 'DISCREPANCY')),
            CONSTRAINT ck_shifts_received_diff_user CHECK (received_by IS NULL OR received_by <> user_id),
            CONSTRAINT ck_shifts_resolved_diff CHECK (
                resolved_by IS NULL
                OR (resolved_by <> user_id AND (received_by IS NULL OR resolved_by <> received_by))
            ),
            CONSTRAINT ck_shifts_force_close CHECK (
                force_closed_by IS NULL
                OR (force_close_reason IS NOT NULL AND status <> 'RECONCILED')
            )
        );

        CREATE UNIQUE INDEX uq_shifts_one_open_per_user
            ON shifts (user_id)
            WHERE status = 'OPEN';

        -- Chưa thêm planned_trip_id ở mốc 1 (để DB02 thêm FK -> planned_trips)
        CREATE TABLE trips (
            id          uuid PRIMARY KEY,
            shift_id    uuid NOT NULL REFERENCES shifts(id),
            direction   text NOT NULL CHECK (direction IN ('OUT', 'BACK')),
            started_at  timestamptz NOT NULL,
            ended_at    timestamptz,
            auto_closed boolean NOT NULL DEFAULT FALSE,
            incident    boolean NOT NULL DEFAULT FALSE
        );

        CREATE TABLE physical_cards (
            id                 uuid PRIMARY KEY,
            uid                text NOT NULL UNIQUE,
            owner_user_id      uuid NOT NULL REFERENCES users(id),
            managed_by_user_id uuid REFERENCES users(id),
            card_type          text NOT NULL CHECK (card_type IN ('STANDARD', 'CONCESSION')),
            expiry_date        date,
            deposit_amount     integer NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
            status             text NOT NULL CHECK (status IN ('ACTIVE', 'LOCKED', 'RETURNED')),
            locked_at          timestamptz
        );

        -- Chưa thêm child_pass_id ở mốc 1 (để DB02 thêm FK -> child_passes)
        CREATE TABLE scan_logs (
            id                uuid PRIMARY KEY,
            device_id         uuid NOT NULL REFERENCES devices(id),
            device_seq        bigint,
            prev_hmac         bytea,
            trip_id           uuid REFERENCES trips(id),
            tap               text NOT NULL CHECK (tap IN ('ON', 'OFF')),
            vehicle_plate     text,
            stop_seq          integer,
            stop_source       text CHECK (stop_source IS NULL OR stop_source IN ('GPS', 'MANUAL')),
            matched_on_id     uuid REFERENCES scan_logs(id),
            method            text NOT NULL CHECK (method IN ('QR', 'NFC', 'CCCD', 'CASH', 'MANUAL_FREE', 'APP_GPS', 'COMPANION', 'CHILD_QR')),
            user_id           uuid REFERENCES users(id),
            card_id           uuid REFERENCES physical_cards(id),
            raw_card_uid      text,
            companion_of_id   uuid REFERENCES scan_logs(id),
            cccd_hash         text,
            manual_reason     text CHECK (manual_reason IS NULL OR manual_reason IN ('UNDER_AGE', 'ELDERLY_VNEID', 'CCCD_UNREADABLE', 'VEHICLE_TRANSFER', 'OTHER')),
            receipt_no        text,
            qr_nonce          text,
            qr_issued_at      timestamptz,
            scanned_at        timestamptz NOT NULL,
            lat               double precision,
            lng               double precision,
            confirm_lat       double precision,
            confirm_lng       double precision,
            gps_check         text CHECK (gps_check IS NULL OR gps_check IN ('THREE_WAY', 'PHONE_ONLY')),
            bus_distance_m    integer,
            exit_methods      text,
            mode              text NOT NULL CHECK (mode IN ('ONLINE', 'OFFLINE', 'PENDING')),
            pos_result        text CHECK (pos_result IS NULL OR pos_result IN ('GREEN', 'RED', 'YELLOW')),
            fare_charged      integer CHECK (fare_charged IS NULL OR fare_charged >= 0),
            fare_rule_applied text,
            loss_reason       text CHECK (loss_reason IS NULL OR loss_reason IN ('UNKNOWN_CARD', 'DELETED_ACCOUNT', 'CARD_LOCKED', 'CHILD_OVER_LIMIT')),
            synced_at         timestamptz NOT NULL DEFAULT now()
        );

        CREATE UNIQUE INDEX uq_scan_logs_device_seq
            ON scan_logs (device_id, device_seq)
            WHERE device_seq IS NOT NULL;

        CREATE TABLE review_flags (
            id          uuid PRIMARY KEY,
            kind        text NOT NULL CHECK (kind IN ('CARD_TWO_BUSES', 'QR_TWO_BUSES', 'CCCD_TWO_BUSES', 'CHILD_TWO_BUSES', 'MANUAL_HIGH', 'CHAIN_GAP', 'APP_REFUND_HIGH', 'STOP_MISMATCH', 'EXIT_NOT_ON_ROUTE')),
            target_type text NOT NULL CHECK (target_type IN ('CARD', 'USER', 'DEVICE', 'SHIFT', 'CHILD_PASS')),
            target_id   uuid NOT NULL,
            scan_log_id uuid REFERENCES scan_logs(id),
            evidence    jsonb NOT NULL,
            status      text NOT NULL CHECK (status IN ('OPEN', 'DISMISSED', 'CONFIRMED')),
            conclusion  text,
            reviewed_by uuid REFERENCES users(id),
            created_at  timestamptz NOT NULL DEFAULT now(),
            reviewed_at timestamptz
        );
        """
    )

    # ------------------------------------------------------------------
    # 4. Ví, sổ cái, lệnh nạp, blacklist — 4 bảng (tổng cộng 25 bảng)
    # ------------------------------------------------------------------
    op.execute(
        """
        CREATE TABLE wallets (
            id           uuid PRIMARY KEY,
            user_id      uuid NOT NULL UNIQUE REFERENCES users(id),
            debt_balance integer NOT NULL DEFAULT 0 CHECK (debt_balance >= 0)
        );

        CREATE TABLE payment_orders (
            id         uuid PRIMARY KEY,
            code       text NOT NULL UNIQUE,
            wallet_id  uuid NOT NULL REFERENCES wallets(id),
            gateway    text NOT NULL CHECK (gateway IN ('MOMO', 'VNPAY')),
            amount     integer NOT NULL CHECK (amount > 0),
            status     text NOT NULL CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED')),
            created_at timestamptz NOT NULL DEFAULT now(),
            settled_at timestamptz
        );

        -- Chưa thêm complaint_id, pass_id ở mốc 1 (để DB02 thêm FK -> complaints, passes)
        CREATE TABLE wallet_transactions (
            id               uuid PRIMARY KEY,
            wallet_id        uuid NOT NULL REFERENCES wallets(id),
            type             text NOT NULL CHECK (type IN (
                'TOPUP', 'CASH_TOPUP', 'FARE', 'FARE_ADJUST_REFUND', 'FARE_ADJUST_CHARGE',
                'DEBT', 'DEBT_REPAY', 'COMPLAINT_REFUND', 'CARD_DEPOSIT', 'DEPOSIT_REFUND',
                'CARD_RETURN_REFUND', 'PASS_PURCHASE', 'PASS_REFUND'
            )),
            amount           integer NOT NULL,
            scan_log_id      uuid REFERENCES scan_logs(id),
            shift_id         uuid REFERENCES shifts(id),
            payment_order_id uuid REFERENCES payment_orders(id),
            idempotency_key  text NOT NULL UNIQUE,
            created_at       timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE blacklist (
            id               uuid PRIMARY KEY,
            target_type      text NOT NULL CHECK (target_type IN ('CARD', 'USER', 'DEVICE', 'CHILD_PASS')),
            target_id        uuid NOT NULL,
            child_qr_version integer,
            reason           text NOT NULL CHECK (reason IN ('LOST', 'DEBT', 'SUSPECTED_CLONE', 'RETURNED', 'REPLACED', 'LOCKED_BY_OWNER')),
            version          bigint NOT NULL,
            created_at       timestamptz NOT NULL DEFAULT now(),
            removed_at       timestamptz
        );
        """
    )

    # ------------------------------------------------------------------
    # 5. Cấp quyền cho tb_app và tb_report (bảng mới mặc định không có quyền)
    # ------------------------------------------------------------------
    op.execute(
        """
        -- tb_app: đọc/ghi cho các bảng nghiệp vụ thông thường
        GRANT SELECT, INSERT, UPDATE, DELETE ON
            transport_companies,
            users,
            user_roles,
            devices,
            sessions,
            otp_challenges,
            notifications,
            fare_groups,
            fare_group_prices,
            fare_policies,
            routes,
            route_versions,
            stops,
            route_stops,
            shift_assignments,
            shifts,
            trips,
            physical_cards,
            review_flags,
            wallets,
            payment_orders,
            blacklist
        TO tb_app;

        -- tb_app: bảng chỉ thêm (không UPDATE, không DELETE)
        GRANT SELECT, INSERT ON wallet_transactions, audit_logs TO tb_app;

        -- tb_app: scan_logs chỉ thêm và sửa đúng cột matched_on_id
        GRANT SELECT, INSERT ON scan_logs TO tb_app;
        GRANT UPDATE (matched_on_id) ON scan_logs TO tb_app;

        -- tb_report: chỉ đọc; không đọc sessions, otp_challenges
        GRANT SELECT ON
            transport_companies,
            user_roles,
            notifications,
            audit_logs,
            fare_groups,
            fare_group_prices,
            fare_policies,
            routes,
            route_versions,
            stops,
            route_stops,
            shift_assignments,
            shifts,
            trips,
            physical_cards,
            scan_logs,
            review_flags,
            wallets,
            payment_orders,
            wallet_transactions,
            blacklist
        TO tb_report;

        -- tb_report: cấp quyền đọc từng cột cho users (bỏ password_hash)
        GRANT SELECT (
            id, phone, username, pending_phone, pending_phone_by, full_name,
            company_id, cccd_hash, birth_year, concession, concession_until,
            ekyc_verified, status, created_by, approved_by, created_at
        ) ON users TO tb_report;

        -- tb_report: cấp quyền đọc từng cột cho devices (bỏ hmac_key_enc)
        GRANT SELECT (
            id, kind, name, status, approved_by, approved_at, decision_note,
            enrolled_at, last_used_at, user_id, company_id, vehicle_plate,
            counter_location, public_key, cert_expires_at, revoked_at,
            suspicious, last_seq, last_hmac, revoke_version
        ) ON devices TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS
            blacklist,
            wallet_transactions,
            payment_orders,
            wallets,
            review_flags,
            scan_logs,
            physical_cards,
            trips,
            shifts,
            shift_assignments,
            route_stops,
            stops,
            route_versions,
            routes,
            fare_policies,
            fare_group_prices,
            fare_groups,
            audit_logs,
            notifications,
            otp_challenges,
            sessions,
            devices,
            user_roles,
            users,
            transport_companies
        CASCADE;

        DROP FUNCTION IF EXISTS tb_check_pos_holder_overlap();
        DROP FUNCTION IF EXISTS tb_check_fare_policies();
        DROP FUNCTION IF EXISTS tb_check_fare_group_prices();
        DROP FUNCTION IF EXISTS tb_check_route_versions();
        DROP FUNCTION IF EXISTS tb_check_no_overlap_route_stops_ins();
        DROP FUNCTION IF EXISTS tb_check_no_overlap_route_stops();
        """
    )
