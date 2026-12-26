#!/usr/bin/env bash
# Nạp đủ tuyến OSM, địa điểm và lịch chạy tham khảo lên máy AWS. Chạy lại không tạo trùng.
# Chuẩn bị file: docs/09-deployment/aws.md mục "Nạp đủ dữ liệu".
#   bash load-data.sh <thư mục chứa more_routes.json.gz, hcm-transit.json.gz, places.sql.xz>
set -euo pipefail
src="$(cd "${1:?thiếu thư mục dữ liệu}" && pwd)"
export HOME="${HOME:-/root}" PATH="$PATH:/snap/bin"
cd "${TB_ROOT:-/opt/ticketbus}/current"
for f in more_routes.json.gz hcm-transit.json.gz places.sql.xz; do
  [ -s "$src/$f" ] || { echo "Lỗi: thiếu $src/$f" >&2; exit 1; }
done
chmod a+rx "$src"; chmod a+r "$src"/*

compose() { docker compose -p "${COMPOSE_PROJECT_NAME:-ticketbus}" -f docker-compose.yml -f docker-compose.aws.yml "$@"; }
sql() { compose exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d ticketbus "$@"; }

echo "1/4 Sao lưu"
bash scripts/aws/backup.sh | tail -1

echo "2/4 Tuyến"
compose run --rm --no-deps -v "$src/more_routes.json.gz:/app/data/processed/more_routes.json.gz:ro" \
  migrate python seed/seed_osm_routes.py 2> /dev/null

echo "3/4 Địa điểm"
if [ "$(sql -Atc 'SELECT count(*) FROM places')" = 0 ]; then
  xz -dc "$src/places.sql.xz" | sql -q -1 > /dev/null
  sql -qc 'ANALYZE places'
else
  echo "Đã có địa điểm, bỏ qua."
fi

echo "4/4 Lịch chạy"
compose run --rm --no-deps -v "$src/hcm-transit.json.gz:/app/data/raw/toidi/hcm-transit.json.gz:ro" \
  migrate python seed/load_timetables.py 2> /dev/null

sql -Atc "SELECT 'Tuyến ' || (SELECT count(*) FROM routes) || ', trạm ' || (SELECT count(*) FROM stops)
  || ', địa điểm ' || (SELECT count(*) FROM places) || ', bảng lịch ' || (SELECT count(*) FROM timetables)"
