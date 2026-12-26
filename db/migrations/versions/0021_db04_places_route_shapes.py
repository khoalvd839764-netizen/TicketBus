"""DB04: bảng places, route_shapes, extension unaccent/pg_trgm và chỉ mục trigram tìm địa điểm."""
from __future__ import annotations

from alembic import op

revision = "0021_db04_places_route_shapes"
down_revision = "0020_veh_pos_delete_grant"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE EXTENSION IF NOT EXISTS unaccent;
        CREATE EXTENSION IF NOT EXISTS pg_trgm;

        CREATE TABLE places (
            id             uuid PRIMARY KEY,
            source         text             NOT NULL,
            source_ref     text             NOT NULL UNIQUE,
            name           text             NOT NULL,
            name_search    text             NOT NULL,
            address        text,
            address_search text,
            category       text,
            lat            double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
            lng            double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
            confidence     double precision CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
            data_release   text
        );
        CREATE INDEX idx_places_name_search_trgm ON places USING gin (name_search gin_trgm_ops);
        CREATE INDEX idx_places_address_search_trgm ON places USING gin (address_search gin_trgm_ops);
        CREATE INDEX idx_places_lat_lng ON places (lat, lng);

        CREATE TABLE route_shapes (
            route_id   uuid  NOT NULL REFERENCES routes(id),
            direction  text  NOT NULL CHECK (direction IN ('OUT', 'BACK')),
            valid_from date  NOT NULL,
            valid_to   date,
            path       jsonb NOT NULL,
            PRIMARY KEY (route_id, direction, valid_from),
            CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );

        GRANT SELECT ON places, route_shapes TO tb_app, tb_report;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS route_shapes;
        DROP TABLE IF EXISTS places;
        """
    )
