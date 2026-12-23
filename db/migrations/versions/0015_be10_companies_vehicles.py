"""BE10: hợp đồng đơn vị vận tải, giao tuyến theo ngày (chặn chồng ngày ở DB) và danh sách xe/phù hiệu.

Revision ID: 0015_be10_companies_vehicles
Revises: 0014_be09_ops_tables
Create Date: 2026-12-23
"""
from typing import Sequence, Union

from alembic import op

revision: str = "0015_be10_companies_vehicles"
down_revision: Union[str, None] = "0014_be09_ops_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        CREATE EXTENSION IF NOT EXISTS btree_gist;

        CREATE TABLE company_contracts (
            id           uuid PRIMARY KEY,
            company_id   uuid NOT NULL REFERENCES transport_companies(id),
            contract_no  text NOT NULL UNIQUE,
            award_type   text NOT NULL CHECK (award_type IN ('TENDER', 'ORDER')),
            decision_no  text NOT NULL,
            starts_on    date NOT NULL,
            ends_on      date NOT NULL,
            document_url text,
            CONSTRAINT ck_company_contracts_dates CHECK (ends_on >= starts_on)
        );
        CREATE INDEX idx_company_contracts_company ON company_contracts (company_id, starts_on DESC);

        CREATE TABLE contract_routes (
            contract_id uuid NOT NULL REFERENCES company_contracts(id) ON DELETE CASCADE,
            route_id    uuid NOT NULL REFERENCES routes(id),
            valid_from  date NOT NULL,
            valid_to    date NOT NULL,
            PRIMARY KEY (contract_id, route_id, valid_from),
            CONSTRAINT ck_contract_routes_dates CHECK (valid_to >= valid_from),
            CONSTRAINT ex_contract_routes_no_overlap
                EXCLUDE USING gist (route_id WITH =, daterange(valid_from, valid_to, '[]') WITH &&)
        );
        CREATE INDEX idx_contract_routes_route ON contract_routes (route_id, valid_from, valid_to);

        CREATE TABLE vehicles (
            id               uuid PRIMARY KEY,
            company_id       uuid NOT NULL REFERENCES transport_companies(id),
            plate            text NOT NULL UNIQUE,
            seats            integer NOT NULL CHECK (seats > 0),
            badge_no         text NOT NULL,
            badge_expires_on date NOT NULL,
            status           text NOT NULL CHECK (status IN ('ACTIVE', 'INACTIVE'))
        );
        CREATE INDEX idx_vehicles_company_status ON vehicles (company_id, status);

        -- Bù hợp đồng và xe cho dữ liệu Mốc 1 đã có sẵn để ca cũ vẫn mở được sau khi nâng migration
        INSERT INTO company_contracts (id, company_id, contract_no, award_type, decision_no, starts_on, ends_on)
        SELECT gen_random_uuid(), tc.id, 'HD-M1-' || left(tc.id::text, 8), 'ORDER', 'QD-M1-SEED', DATE '2025-01-01', DATE '2029-12-31'
        FROM transport_companies tc
        WHERE EXISTS (SELECT 1 FROM routes r WHERE r.company_id = tc.id)
        ON CONFLICT (contract_no) DO NOTHING;

        INSERT INTO contract_routes (contract_id, route_id, valid_from, valid_to)
        SELECT cc.id, r.id, cc.starts_on, cc.ends_on
        FROM routes r
        JOIN company_contracts cc ON cc.company_id = r.company_id AND cc.contract_no = 'HD-M1-' || left(r.company_id::text, 8)
        WHERE r.company_id IS NOT NULL
          AND NOT EXISTS (
              SELECT 1 FROM contract_routes cr
              WHERE cr.route_id = r.id
                AND daterange(cr.valid_from, cr.valid_to, '[]') && daterange(cc.starts_on, cc.ends_on, '[]')
          )
        ON CONFLICT DO NOTHING;

        INSERT INTO vehicles (id, company_id, plate, seats, badge_no, badge_expires_on, status)
        SELECT DISTINCT ON (sa.vehicle_plate)
               gen_random_uuid(), sa.company_id, sa.vehicle_plate, 45,
               'PH-' || sa.vehicle_plate, DATE '2029-12-31', 'ACTIVE'
        FROM shift_assignments sa
        WHERE sa.vehicle_plate IS NOT NULL AND btrim(sa.vehicle_plate) <> ''
        ON CONFLICT (plate) DO NOTHING;

        GRANT SELECT, INSERT, UPDATE, DELETE ON company_contracts, contract_routes, vehicles TO tb_app;
        GRANT SELECT ON company_contracts, contract_routes, vehicles TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS vehicles;
        DROP TABLE IF EXISTS contract_routes;
        DROP TABLE IF EXISTS company_contracts;
        """
    )
