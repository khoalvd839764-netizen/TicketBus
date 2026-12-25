"""Trao đổi trong yêu cầu hỗ trợ và tình trạng máy do POS báo về."""

from alembic import op

revision = "0029_ticket_msgs_device"
down_revision = "0028_bank_deposits"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE support_ticket_messages (
            id         uuid PRIMARY KEY,
            ticket_id  uuid NOT NULL REFERENCES support_tickets(id),
            author_id  uuid NOT NULL REFERENCES users(id),
            from_it    boolean NOT NULL,
            body       text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT clock_timestamp()
        );
        CREATE INDEX idx_support_ticket_messages ON support_ticket_messages (ticket_id, created_at);
        GRANT SELECT, INSERT ON support_ticket_messages TO tb_app;
        GRANT SELECT ON support_ticket_messages TO tb_report;

        ALTER TABLE devices
            ADD COLUMN status_reported_at timestamptz,
            ADD COLUMN app_version        text,
            ADD COLUMN battery_pct        smallint CHECK (battery_pct BETWEEN 0 AND 100),
            ADD COLUMN pending_count      integer CHECK (pending_count >= 0);
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE devices
            DROP COLUMN status_reported_at, DROP COLUMN app_version,
            DROP COLUMN battery_pct, DROP COLUMN pending_count;
        DROP TABLE support_ticket_messages;
        """
    )
