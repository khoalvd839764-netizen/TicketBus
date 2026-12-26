"""Thêm trạng thái eKYC (AUTO_APPROVED / PENDING_REVIEW / APPROVED / REVOKED) để hỗ trợ xác minh nhanh & hậu kiểm thu hồi."""

from alembic import op

revision = "0032_ekyc_status_review"
down_revision = "0031_cccd_profile_docs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS ekyc_status text NOT NULL DEFAULT 'NONE'
                CHECK (ekyc_status IN ('NONE', 'AUTO_APPROVED', 'PENDING_REVIEW', 'APPROVED', 'REVOKED')),
            ADD COLUMN IF NOT EXISTS ekyc_revoked_reason text,
            ADD COLUMN IF NOT EXISTS ekyc_reviewed_by uuid REFERENCES users(id),
            ADD COLUMN IF NOT EXISTS ekyc_reviewed_at timestamptz;

        UPDATE users SET ekyc_status = 'APPROVED' WHERE ekyc_verified = TRUE AND ekyc_status = 'NONE';
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            DROP COLUMN IF EXISTS ekyc_reviewed_at,
            DROP COLUMN IF EXISTS ekyc_reviewed_by,
            DROP COLUMN IF EXISTS ekyc_revoked_reason,
            DROP COLUMN IF EXISTS ekyc_status;
        """
    )
