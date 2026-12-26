"""Cho phép client 'exit_reader' trong bảng device_challenges (review A2)."""
from __future__ import annotations

from alembic import op

revision = "0017_exit_reader_challenge"
down_revision = "0016_be11_counter_otp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE device_challenges
            DROP CONSTRAINT IF EXISTS device_challenges_client_check;
        ALTER TABLE device_challenges
            ADD CONSTRAINT device_challenges_client_check
            CHECK (client IN ('passenger', 'pos', 'counter', 'staff', 'exit_reader'));
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DELETE FROM device_challenges WHERE client = 'exit_reader';
        ALTER TABLE device_challenges
            DROP CONSTRAINT IF EXISTS device_challenges_client_check;
        ALTER TABLE device_challenges
            ADD CONSTRAINT device_challenges_client_check
            CHECK (client IN ('passenger', 'pos', 'counter', 'staff'));
        """
    )
