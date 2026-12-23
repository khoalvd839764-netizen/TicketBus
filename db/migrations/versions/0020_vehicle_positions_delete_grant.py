"""Cấp quyền DELETE trên vehicle_positions cho tb_app để dọn vị trí xe quá hạn lưu."""
from __future__ import annotations

from alembic import op

revision = "0020_veh_pos_delete_grant"
down_revision = "0019_be14_exit_signals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT DELETE ON vehicle_positions TO tb_app;")


def downgrade() -> None:
    op.execute("REVOKE DELETE ON vehicle_positions FROM tb_app;")
