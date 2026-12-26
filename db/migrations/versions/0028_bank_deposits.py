"""Quản lý đơn vị ghi nhận đã nộp tiền ca vào ngân hàng; bản ghi chỉ thêm."""

from alembic import op

revision = "0028_bank_deposits"
down_revision = "0027_service_feedback"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE bank_deposits (
            id              uuid PRIMARY KEY,
            company_id      uuid NOT NULL REFERENCES transport_companies(id),
            amount          integer NOT NULL CHECK (amount > 0),
            expected_amount integer NOT NULL CHECK (expected_amount > 0),
            deposited_on    date NOT NULL,
            proof_key       text NOT NULL,
            note            text,
            recorded_by     uuid NOT NULL REFERENCES users(id),
            created_at      timestamptz NOT NULL DEFAULT now(),
            CONSTRAINT ck_bank_deposits_note CHECK (amount = expected_amount OR note IS NOT NULL)
        );
        CREATE INDEX idx_bank_deposits_company ON bank_deposits (company_id, created_at DESC);
        -- Khóa chính là ca: một ca chỉ nộp một lần
        CREATE TABLE bank_deposit_shifts (
            shift_id   uuid PRIMARY KEY REFERENCES shifts(id),
            deposit_id uuid NOT NULL REFERENCES bank_deposits(id),
            amount     integer NOT NULL CHECK (amount > 0)
        );
        CREATE INDEX idx_bank_deposit_shifts_deposit ON bank_deposit_shifts (deposit_id);
        -- Không cấp UPDATE, DELETE: bản ghi không sửa, không xóa
        GRANT SELECT, INSERT ON bank_deposits, bank_deposit_shifts TO tb_app;
        GRANT SELECT ON bank_deposits, bank_deposit_shifts TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE bank_deposit_shifts; DROP TABLE bank_deposits")
