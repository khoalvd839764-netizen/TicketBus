"""Một lượt lên tối đa một lượt xuống từ đầu đọc; OTP quầy dùng một lần cho mỗi thao tác (review vòng 2)."""
from __future__ import annotations

from alembic import op

revision = "0018_exit_unique_otp_ops"
down_revision = "0017_exit_reader_challenge"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE otp_challenges ADD COLUMN consumed_ops jsonb NOT NULL DEFAULT '{}'::jsonb")
    # Dữ liệu trùng có sẵn: giữ lượt xuống muộn nhất (đúng lượt mà phép tính lại đang dùng), gỡ ghép các lượt còn lại
    # và ghi nhật ký giá trị cũ. Không đụng sổ cái nên không đổi tiền.
    op.execute(
        """
        WITH ranked AS (
            SELECT id, matched_on_id,
                   row_number() OVER (PARTITION BY matched_on_id ORDER BY scanned_at DESC, id DESC) AS rn
            FROM scan_logs
            WHERE tap = 'OFF' AND method IN ('QR', 'NFC') AND matched_on_id IS NOT NULL
        ), unlinked AS (
            UPDATE scan_logs s SET matched_on_id = NULL
            FROM ranked r
            WHERE s.id = r.id AND r.rn > 1
            RETURNING s.id, r.matched_on_id AS old_match
        )
        INSERT INTO audit_logs (id, action, entity, entity_id, before, after, reason)
        SELECT gen_random_uuid(), 'SCAN_EXIT_UNLINK_DUPLICATE', 'scan_logs', id,
               jsonb_build_object('matched_on_id', old_match), jsonb_build_object('matched_on_id', NULL),
               'Migration 0018: gỡ lượt xuống ghép trùng cùng một lượt lên'
        FROM unlinked
        """
    )
    op.execute(
        """
        CREATE UNIQUE INDEX uq_scan_logs_reader_exit
            ON scan_logs (matched_on_id) WHERE tap = 'OFF' AND method IN ('QR', 'NFC')
        """
    )


def downgrade() -> None:
    # Các lượt đã gỡ ghép không tự ghép lại; giá trị cũ nằm trong audit_logs
    op.execute("DROP INDEX IF EXISTS uq_scan_logs_reader_exit")
    op.execute("ALTER TABLE otp_challenges DROP COLUMN IF EXISTS consumed_ops")
