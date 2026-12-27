"""Thưởng theo mốc (pay_bonus_rules) và khoản lương riêng (pay_adjustments)."""
from __future__ import annotations

from alembic import op

revision = "0035_pay_bonuses_adjustments"
down_revision = "0034_pickup_requests"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE pay_bonus_rules (
            id          uuid PRIMARY KEY,
            company_id  uuid NOT NULL REFERENCES transport_companies(id),
            duty        text NOT NULL,
            metric      text NOT NULL,
            threshold   integer NOT NULL,
            amount      integer NOT NULL,
            valid_from  date NOT NULL,
            valid_to    date,
            created_by  uuid NOT NULL REFERENCES users(id),
            created_at  timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT ck_pay_bonus_duty CHECK (duty IN ('DRIVER', 'ATTENDANT', 'CASHIER')),
            CONSTRAINT ck_pay_bonus_metric CHECK (metric IN ('TRIPS', 'DAYS')),
            CONSTRAINT ck_pay_bonus_threshold CHECK (threshold > 0),
            CONSTRAINT ck_pay_bonus_amount CHECK (amount > 0),
            CONSTRAINT ck_pay_bonus_first_day CHECK (EXTRACT(DAY FROM valid_from) = 1),
            CONSTRAINT ck_pay_bonus_dates CHECK (valid_to IS NULL OR valid_to >= valid_from)
        );
        CREATE INDEX idx_pay_bonus_rules_lookup
            ON pay_bonus_rules (company_id, duty, metric, valid_from);

        -- Chỉ thêm và đóng hạn (valid_to); không cấp DELETE
        GRANT SELECT, INSERT ON pay_bonus_rules TO tb_app;
        GRANT UPDATE (valid_to) ON pay_bonus_rules TO tb_app;
        GRANT SELECT ON pay_bonus_rules TO tb_report;

        CREATE TABLE pay_adjustments (
            id          uuid PRIMARY KEY,
            company_id  uuid NOT NULL REFERENCES transport_companies(id),
            user_id     uuid NOT NULL REFERENCES users(id),
            month       date NOT NULL,
            kind        text NOT NULL,
            amount      integer NOT NULL,
            reason      text NOT NULL,
            corrects_id uuid REFERENCES pay_adjustments(id),
            status      text NOT NULL DEFAULT 'PENDING',
            created_by  uuid NOT NULL REFERENCES users(id),
            created_at  timestamptz NOT NULL DEFAULT now(),
            reviewed_by uuid REFERENCES users(id),
            reviewed_at timestamptz,
            review_note text,
            voided_by   uuid REFERENCES users(id),
            voided_at   timestamptz,
            void_reason text,
            CONSTRAINT ck_pay_adj_month_first CHECK (EXTRACT(DAY FROM month) = 1),
            CONSTRAINT ck_pay_adj_kind CHECK (kind IN ('ALLOWANCE', 'BONUS', 'BACKPAY', 'CORRECTION')),
            CONSTRAINT ck_pay_adj_amount CHECK (
                (kind IN ('ALLOWANCE', 'BONUS', 'BACKPAY') AND amount > 0 AND corrects_id IS NULL)
                OR (kind = 'CORRECTION' AND amount < 0 AND corrects_id IS NOT NULL)
            ),
            CONSTRAINT ck_pay_adj_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'VOIDED')),
            CONSTRAINT ck_pay_adj_no_self_review CHECK (reviewed_by IS NULL OR reviewed_by <> created_by),
            CONSTRAINT ck_pay_adj_no_self_void CHECK (voided_by IS NULL OR voided_by <> created_by),
            CONSTRAINT ck_pay_adj_reason_nonempty CHECK (length(btrim(reason)) > 0)
        );
        CREATE INDEX idx_pay_adjustments_company_month
            ON pay_adjustments (company_id, month, status);
        CREATE INDEX idx_pay_adjustments_user_month
            ON pay_adjustments (user_id, month, status);
        CREATE INDEX idx_pay_adjustments_corrects
            ON pay_adjustments (corrects_id) WHERE corrects_id IS NOT NULL;

        -- Không cấp DELETE; UPDATE chỉ trên các cột duyệt và hủy
        GRANT SELECT, INSERT ON pay_adjustments TO tb_app;
        GRANT UPDATE (status, reviewed_by, reviewed_at, review_note, voided_by, voided_at, void_reason)
            ON pay_adjustments TO tb_app;
        GRANT SELECT ON pay_adjustments TO tb_report;

        -- Đặt lại đơn giá trong cùng một ngày: bản tạo sau thắng
        ALTER TABLE pay_rates ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE pay_rates DROP COLUMN created_at")
    op.execute("DROP TABLE IF EXISTS pay_adjustments, pay_bonus_rules")
