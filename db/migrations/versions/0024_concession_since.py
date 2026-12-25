"""Ngày kích hoạt ưu đãi đối tượng, để app khách hiện lại."""

from alembic import op

revision = "0024_concession_since"
down_revision = "0023_payee_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # HSSV lấy lại được ngày duyệt hồ sơ; người cao tuổi có sẵn không lưu ngày nên để trống
    op.execute(
        """
        ALTER TABLE users ADD COLUMN concession_since timestamptz;
        UPDATE users u SET concession_since = (
            SELECT max(a.reviewed_at) FROM card_applications a
            WHERE a.user_id = u.id AND a.status = 'APPROVED'
        )
        WHERE u.concession = 'STUDENT';
        GRANT SELECT (concession_since) ON users TO tb_report;
        """
    )


def downgrade() -> None:
    op.execute("ALTER TABLE users DROP COLUMN concession_since")
