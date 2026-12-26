#!/usr/bin/env bash
# Sao lưu database và ảnh lên S3. Tên file giống bản local nên khôi phục bằng `tb.sh restore`.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# shellcheck source=scripts/aws/lib.sh
. scripts/aws/lib.sh

out="$(bash scripts/tb.sh backup)"
echo "$out"
dump="$(sed -n 's/^Đã sao lưu: //p' <<< "$out")"
[ -s "$dump" ] || die "không thấy file sao lưu."
uploads="${dump%.dump}-uploads.tar.gz"
[ -s "$uploads" ] || die "thiếu bản sao lưu ảnh."
for f in "$dump" "$uploads"; do
  aws s3 cp --only-show-errors "$f" "s3://$BUCKET/backups/$(basename "$f")"
done
find "$TB_ROOT/backups" -maxdepth 1 -type f -name 'ticketbus-*' -mtime +3 -delete
echo "Đã đưa lên s3://$BUCKET/backups/"
