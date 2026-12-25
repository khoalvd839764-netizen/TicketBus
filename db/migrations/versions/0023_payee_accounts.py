"""Tài khoản nhận tiền nạp ví, đổi qua duyệt thay đổi (loại PAYEE)."""

from alembic import op

revision = "0023_payee_accounts"
down_revision = "0022_topup_vietqr_gateway"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Chỉ thêm, không sửa: dòng mới nhất là tài khoản đang dùng, dòng cũ giữ làm lịch sử
    op.execute(
        """
        CREATE TABLE payee_accounts (
            seq               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            bank_bin          text NOT NULL,
            account_number    text NOT NULL,
            account_name      text NOT NULL,
            change_request_id uuid NOT NULL UNIQUE REFERENCES change_requests(id),
            created_at        timestamptz NOT NULL DEFAULT now()
        );
        GRANT SELECT, INSERT ON payee_accounts TO tb_app;
        GRANT SELECT ON payee_accounts TO tb_report;
        ALTER TABLE change_requests DROP CONSTRAINT change_requests_kind_check;
        ALTER TABLE change_requests ADD CONSTRAINT change_requests_kind_check
            CHECK (kind IN ('FARE', 'POLICY', 'ROUTE', 'REFUND', 'COMPANY', 'PAYEE'));
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE payee_accounts;
        ALTER TABLE change_requests DROP CONSTRAINT change_requests_kind_check;
        ALTER TABLE change_requests ADD CONSTRAINT change_requests_kind_check
            CHECK (kind IN ('FARE', 'POLICY', 'ROUTE', 'REFUND', 'COMPANY')) NOT VALID;
        """
    )
