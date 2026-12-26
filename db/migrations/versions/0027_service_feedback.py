"""Phản ánh dịch vụ của khách, đơn vị khai thác tuyến trả lời."""

from alembic import op

revision = "0027_service_feedback"
down_revision = "0026_split_center_scope"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE service_feedback (
            id            uuid PRIMARY KEY,
            number        bigserial UNIQUE,
            user_id       uuid NOT NULL REFERENCES users(id),
            company_id    uuid NOT NULL REFERENCES transport_companies(id),
            route_id      uuid NOT NULL REFERENCES routes(id),
            kind          text NOT NULL CHECK (kind IN ('ATTITUDE', 'SKIPPED_STOP', 'LOST_ITEM', 'OTHER')),
            vehicle_plate text,
            occurred_at   timestamptz NOT NULL,
            description   text NOT NULL,
            status        text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ANSWERED')),
            reply         text,
            replied_by    uuid REFERENCES users(id),
            replied_at    timestamptz,
            created_at    timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT ck_service_feedback_answered CHECK (
                (status = 'ANSWERED') = (reply IS NOT NULL AND replied_by IS NOT NULL AND replied_at IS NOT NULL)
            )
        );
        CREATE INDEX idx_service_feedback_company ON service_feedback (company_id, status, created_at DESC);
        CREATE INDEX idx_service_feedback_user ON service_feedback (user_id, created_at DESC);
        GRANT SELECT, INSERT, UPDATE ON service_feedback TO tb_app;
        GRANT USAGE ON SEQUENCE service_feedback_number_seq TO tb_app;
        GRANT SELECT ON service_feedback TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE service_feedback")
