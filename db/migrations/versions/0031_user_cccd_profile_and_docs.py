"""Bổ sung thông tin nhân thân từ CCCD (ngày sinh, quê quán, ảnh CCCD đối chiếu) và ảnh CCCD cho hồ sơ ưu đãi."""

from alembic import op

revision = "0031_cccd_profile_docs"
down_revision = "0030_bank_deposit_void"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE users
            ADD COLUMN IF NOT EXISTS birth_date date,
            ADD COLUMN IF NOT EXISTS hometown text,
            ADD COLUMN IF NOT EXISTS cccd_front_image_url text,
            ADD COLUMN IF NOT EXISTS cccd_back_image_url text,
            ADD COLUMN IF NOT EXISTS cccd_selfie_image_url text;

        ALTER TABLE card_applications
            ADD COLUMN IF NOT EXISTS cccd_document_url text;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE card_applications
            DROP COLUMN IF EXISTS cccd_document_url;

        ALTER TABLE users
            DROP COLUMN IF EXISTS cccd_selfie_image_url,
            DROP COLUMN IF EXISTS cccd_back_image_url,
            DROP COLUMN IF EXISTS cccd_front_image_url,
            DROP COLUMN IF EXISTS hometown,
            DROP COLUMN IF EXISTS birth_date;
        """
    )
