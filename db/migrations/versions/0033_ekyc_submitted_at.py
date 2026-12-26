"""Lưu lúc khách nộp hồ sơ CCCD gần nhất: xếp hàng chờ duyệt và chặn duyệt nhầm bản khách vừa thay."""

from alembic import op

revision = "0033_ekyc_submitted_at"
down_revision = "0032_ekyc_status_review"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ADD COLUMN IF NOT EXISTS ekyc_submitted_at timestamptz")


def downgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN IF EXISTS ekyc_submitted_at")
