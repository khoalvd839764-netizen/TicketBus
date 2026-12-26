"""Lệnh nạp nhận thêm cổng VIETQR."""

from alembic import op

revision = "0022_topup_vietqr_gateway"
down_revision = "0021_db04_places_route_shapes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE payment_orders DROP CONSTRAINT payment_orders_gateway_check;
        ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_gateway_check
            CHECK (gateway IN ('MOMO', 'VNPAY', 'VIETQR'));
        """
    )


def downgrade() -> None:
    # NOT VALID: giữ lại lệnh VIETQR đã có, chỉ chặn lệnh mới
    op.execute(
        """
        ALTER TABLE payment_orders DROP CONSTRAINT payment_orders_gateway_check;
        ALTER TABLE payment_orders ADD CONSTRAINT payment_orders_gateway_check
            CHECK (gateway IN ('MOMO', 'VNPAY')) NOT VALID;
        """
    )
