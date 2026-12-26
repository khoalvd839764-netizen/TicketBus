"""Mở rộng mục đích OTP cho nghiệp vụ quầy (BE11)."""
from __future__ import annotations

from alembic import op

revision = "0016_be11_counter_otp"
down_revision = "0015_be10_companies_vehicles"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE otp_challenges
            DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;
        ALTER TABLE otp_challenges
            ADD CONSTRAINT otp_challenges_purpose_check
            CHECK (purpose IN (
                'LOGIN', 'RESET_PASSWORD', 'CHANGE_DEVICE', 'REPORT_LOST',
                'CARD_ISSUE', 'REPLACE_CARD', 'LOOKUP'
            ));
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DELETE FROM otp_challenges
        WHERE purpose IN ('CARD_ISSUE', 'REPLACE_CARD', 'LOOKUP');
        ALTER TABLE otp_challenges
            DROP CONSTRAINT IF EXISTS otp_challenges_purpose_check;
        ALTER TABLE otp_challenges
            ADD CONSTRAINT otp_challenges_purpose_check
            CHECK (purpose IN ('LOGIN', 'RESET_PASSWORD', 'CHANGE_DEVICE', 'REPORT_LOST'));
        """
    )
