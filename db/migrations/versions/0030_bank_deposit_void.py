"""Hủy phiếu nộp ngân hàng ghi nhầm: phiếu cũ giữ nguyên, ca được trả lại để ghi lại."""

from alembic import op

revision = "0030_bank_deposit_void"
down_revision = "0029_ticket_msgs_device"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE bank_deposit_voids (
            deposit_id uuid PRIMARY KEY REFERENCES bank_deposits(id),
            voided_by  uuid NOT NULL REFERENCES users(id),
            reason     text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        GRANT SELECT, INSERT ON bank_deposit_voids TO tb_app;
        GRANT SELECT ON bank_deposit_voids TO tb_report;

        -- Một ca chỉ nằm trong một phiếu còn hiệu lực
        ALTER TABLE bank_deposit_shifts DROP CONSTRAINT bank_deposit_shifts_pkey;
        ALTER TABLE bank_deposit_shifts ADD PRIMARY KEY (deposit_id, shift_id);
        ALTER TABLE bank_deposit_shifts ADD COLUMN released boolean NOT NULL DEFAULT false;
        CREATE UNIQUE INDEX uq_bank_deposit_shift_active ON bank_deposit_shifts (shift_id) WHERE NOT released;
        -- Chỉ được đánh dấu trả ca, không sửa được tiền hay phiếu
        GRANT UPDATE (released) ON bank_deposit_shifts TO tb_app;
        """
    )


def downgrade() -> None:
    # Mô hình cũ không có phiếu hủy: bỏ hẳn phiếu đã hủy để không bị hiểu là còn hiệu lực
    op.execute(
        """
        CREATE TEMP TABLE voided ON COMMIT DROP AS SELECT deposit_id FROM bank_deposit_voids;
        DROP TABLE bank_deposit_voids;
        DELETE FROM bank_deposit_shifts WHERE deposit_id IN (SELECT deposit_id FROM voided);
        DELETE FROM bank_deposits WHERE id IN (SELECT deposit_id FROM voided);
        DROP INDEX uq_bank_deposit_shift_active;
        ALTER TABLE bank_deposit_shifts DROP COLUMN released;
        ALTER TABLE bank_deposit_shifts DROP CONSTRAINT bank_deposit_shifts_pkey;
        ALTER TABLE bank_deposit_shifts ADD PRIMARY KEY (shift_id);
        """
    )
