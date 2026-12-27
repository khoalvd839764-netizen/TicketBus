"""Tách Quản lý Trung tâm: ops_referrals, support_tickets.review_flag_id, review_flags.company_seen_*."""
from __future__ import annotations

from alembic import op

revision = "0036_center_split_ops_referrals"
down_revision = "0035_pay_bonuses_adjustments"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE ops_referrals (
            id           uuid PRIMARY KEY,
            complaint_id uuid NOT NULL REFERENCES complaints(id),
            route_id     uuid NOT NULL REFERENCES routes(id),
            kind         text NOT NULL,
            note         text NOT NULL,
            status       text NOT NULL DEFAULT 'OPEN',
            created_by   uuid NOT NULL REFERENCES users(id),
            created_at   timestamptz NOT NULL DEFAULT now(),
            answer       text,
            answered_by  uuid REFERENCES users(id),
            answered_at  timestamptz,
            CONSTRAINT ck_ops_referrals_kind CHECK (kind IN ('FARE', 'STOP', 'SCHEDULE')),
            CONSTRAINT ck_ops_referrals_status CHECK (status IN ('OPEN', 'ANSWERED')),
            CONSTRAINT ck_ops_referrals_note_nonempty CHECK (length(btrim(note)) > 0),
            CONSTRAINT ck_ops_referrals_answered CHECK (
                status <> 'ANSWERED'
                OR (answer IS NOT NULL AND length(btrim(answer)) > 0 AND answered_by IS NOT NULL AND answered_at IS NOT NULL)
            )
        );
        CREATE UNIQUE INDEX uq_ops_referrals_one_open
            ON ops_referrals (complaint_id) WHERE status = 'OPEN';
        CREATE INDEX idx_ops_referrals_status_created
            ON ops_referrals (status, created_at DESC);
        CREATE INDEX idx_ops_referrals_complaint
            ON ops_referrals (complaint_id, created_at DESC);

        -- Không cấp DELETE cho tb_app; chỉ UPDATE cột trả lời
        GRANT SELECT, INSERT ON ops_referrals TO tb_app;
        GRANT UPDATE (status, answer, answered_by, answered_at) ON ops_referrals TO tb_app;
        GRANT SELECT ON ops_referrals TO tb_report;

        ALTER TABLE support_tickets
            ADD COLUMN review_flag_id uuid REFERENCES review_flags(id);
        CREATE INDEX idx_support_tickets_review_flag
            ON support_tickets (review_flag_id) WHERE review_flag_id IS NOT NULL;

        ALTER TABLE review_flags
            ADD COLUMN company_seen_by uuid REFERENCES users(id),
            ADD COLUMN company_seen_at timestamptz;
        CREATE INDEX idx_review_flags_company_unseen
            ON review_flags (target_id)
            WHERE target_type = 'SHIFT' AND status = 'CONFIRMED' AND company_seen_at IS NULL;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS idx_review_flags_company_unseen;
        ALTER TABLE review_flags
            DROP COLUMN IF EXISTS company_seen_at,
            DROP COLUMN IF EXISTS company_seen_by;
        DROP INDEX IF EXISTS idx_support_tickets_review_flag;
        ALTER TABLE support_tickets
            DROP COLUMN IF EXISTS review_flag_id;
        DROP TABLE IF EXISTS ops_referrals;
        """
    )
