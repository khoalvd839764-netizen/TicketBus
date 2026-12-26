#!/usr/bin/env bash
# Lệnh chạy TicketBus bằng Docker. Chi tiết: docs/09-deployment/docker.md
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

usage() {
  cat <<'TXT'
Dùng: bash scripts/tb.sh <lệnh>
  init              tạo .env, sinh mật khẩu; không ghi đè giá trị đã có
  dev               bật bản để code
  demo              build và bật bản demo đầy đủ (gồm Web Admin + seed), in địa chỉ LAN
  stop              tắt, giữ nguyên dữ liệu
  status            xem tình trạng
  test [db|backend] chạy test database, test backend, hoặc cả hai; mỗi loại trên db_test mới
  logs [dịch vụ]    xem log, Ctrl+C để thoát
  otp               xem 5 mã OTP mới nhất của bản demo
  psql [tài khoản]  mở database: migrate (mặc định), app, report
  backup            sao lưu database và ảnh (uploads) vào backups/
  restore <file>    khôi phục, thay toàn bộ dữ liệu hiện có (kèm ảnh nếu có)
  load-places [f]   lọc và nạp dữ liệu địa điểm Overture (parquet) vào bảng places
  load-routes       nạp mọi tuyến buýt OSM ngoài 5 tuyến mẫu, giá mẫu đồng giá
  load-timetables   nạp lịch chạy tham khảo (file tải riêng, xem db/seed/load_timetables.py)
  reset             XÓA hết dữ liệu và tạo lại; tự sao lưu trước
TXT
}

die() { echo "Lỗi: $*" >&2; exit 1; }

PROJECT="${COMPOSE_PROJECT_NAME:-ticketbus}"

# Máy chủ AWS đặt TB_AWS=1 (scripts/aws/lib.sh): dùng image từ ECR thay cho bản để code
OVERLAY=docker-compose.dev.yml
[ "${TB_AWS:-}" != 1 ] || OVERLAY=docker-compose.aws.yml

compose() { docker compose -p "$PROJECT" -f docker-compose.yml -f "$OVERLAY" "$@"; }

compose_demo() { docker compose -p "$PROJECT" -f docker-compose.yml "$@"; }

need_env() { [ -f .env ] || die "chưa có .env, chạy: bash scripts/tb.sh init"; }

need_db() { [ -n "$(compose ps -q --status running db)" ] || die "database chưa chạy, chạy: bash scripts/tb.sh dev"; }

confirm() { # $1: việc sắp làm, $2: từ phải gõ
  echo "$1"
  local answer=""
  read -r -p "Gõ $2 để tiếp tục: " answer || true
  [ "$answer" = "$2" ] || die "đã hủy, không thay đổi gì."
}

cmd_init() {
  umask 077
  local created=0 name value line
  [ -f .env ] || { : > .env; }
  chmod 600 .env
  while IFS= read -r line; do
    [[ "$line" =~ ^[A-Z][A-Z0-9_]*= ]] || continue
    name="${line%%=*}"; value="${line#*=}"
    grep -q "^${name}=" .env && continue
    [ -n "$value" ] || value="$(openssl rand -hex 24)"
    # .env có thể thiếu dấu xuống dòng ở cuối
    [ ! -s .env ] || [ -z "$(tail -c1 .env)" ] || echo >> .env
    echo "${name}=${value}" >> .env
    created=$((created + 1))
  done < .env.example
  echo ".env: thêm $created biến, giữ nguyên các biến đã có."
}

cmd_dev() {
  need_env
  # --build: đổi thư viện hay migration thì image cũ không còn đúng
  compose up -d --build
  # nginx không tự đọc lại nginx.conf khi file đổi
  compose up -d --no-deps --force-recreate gateway
  compose up -d --wait db backend gateway
  compose ps -a
}

cmd_demo() {
  need_env
  APP_ENV=demo compose_demo up -d --build
  # nginx không tự đọc lại nginx.conf khi file đổi
  APP_ENV=demo compose_demo up -d --no-deps --force-recreate gateway
  APP_ENV=demo compose_demo up -d --wait db backend web gateway
  compose_demo ps -a
  local port lan_ip
  port="${GATEWAY_PORT:-$(grep -E '^GATEWAY_PORT=' .env | cut -d= -f2 || true)}"
  port="${port:-8080}"
  lan_ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  lan_ip="${lan_ip:-127.0.0.1}"
  echo
  echo "Bản demo đã sẵn sàng:"
  echo "  Web Admin (trên máy):  http://127.0.0.1:${port}"
  echo "  Gateway (mạng LAN):    http://${lan_ip}:${port}"
  echo "  API health:            http://${lan_ip}:${port}/api/v1/health"
  echo "  (Trên máy ảo Android dùng http://10.0.2.2:${port})"
  echo "Mật khẩu nhân viên mẫu chỉ in ở lần chạy đầu: bash scripts/tb.sh logs seed (quên thì dùng Quên mật khẩu)"
  echo "Mã OTP khi đăng nhập: bash scripts/tb.sh otp"
  echo "Trang xem OTP:          http://${lan_ip}:${port}/dev-otp  (token: DEV_OTP_TOKEN trong .env)"
  local otp_token
  otp_token="${DEV_OTP_TOKEN:-$(grep -E '^DEV_OTP_TOKEN=' .env | cut -d= -f2- || true)}"
  if [ -z "$otp_token" ]; then
    echo "Cảnh báo: chưa có DEV_OTP_TOKEN nên trang OTP bị khóa. Chạy: bash scripts/tb.sh init rồi bật lại demo" >&2
    echo "  (nếu .env đã có dòng DEV_OTP_TOKEN= để trống thì xóa dòng đó trước)." >&2
  fi
}

cmd_test() {
  need_env
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
  local rc=0 part="${1:-all}"
  case "$part" in all|db|backend) ;; *) die "test nhận db hoặc backend" ;; esac
  compose --profile test build migrate backend
  if [ "$part" != backend ]; then
    # Test database nâng/hạ migration và cần dữ liệu sạch, nên dùng db_test riêng rồi tạo lại
    compose --profile test rm -sf db_test > /dev/null 2>&1 || true
    compose --profile test up -d --wait db_test
    compose --profile test run --rm --no-deps \
      -v "$PWD/db:/app/db:ro" -v "$PWD/data/processed:/app/data/processed:ro" \
      -e TEST_DB_HOST=db_test \
      -e TEST_DB_PORT=5432 \
      -e DB_APP_PASSWORD="$DB_APP_PASSWORD" \
      -e DB_REPORT_PASSWORD="$DB_REPORT_PASSWORD" \
      migrate pytest -p no:cacheprovider -v tests/ || rc=$?
  fi
  if [ "$part" != db ]; then
    compose --profile test rm -sf db_test > /dev/null 2>&1 || true
    compose --profile test up -d --wait db_test
    if compose --profile test run --rm --no-deps \
      -e DB_HOST=db_test \
      -e DB_PORT=5432 \
      -e DB_NAME=ticketbus \
      -e DB_MIGRATE_PASSWORD="$DB_MIGRATE_PASSWORD" \
      migrate alembic upgrade head; then
      compose --profile test run --rm --no-deps \
        -v "$PWD/db:/app/db:ro" -v "$PWD/data/processed:/app/data/processed:ro" \
        -e APP_ENV=dev \
        -e DB_HOST=db_test \
        -e DB_PORT=5432 \
        -e DB_NAME=ticketbus \
        -e DB_MIGRATE_PASSWORD="$DB_MIGRATE_PASSWORD" \
        -e DB_APP_PASSWORD="$DB_APP_PASSWORD" \
        -e DB_REPORT_PASSWORD="$DB_REPORT_PASSWORD" \
        -e JWT_SECRET_KEY="$JWT_SECRET_KEY" \
        -e HMAC_ENC_KEY="${HMAC_ENC_KEY:-}" \
        -e CCCD_HASH_KEY="${CCCD_HASH_KEY:-}" \
        -e DEVICE_CERT_PRIVATE_KEY="${DEVICE_CERT_PRIVATE_KEY:-}" \
        backend pytest -o cache_dir=/tmp/pytest_cache -v tests/ || rc=$?
    else
      rc=1
    fi
  fi
  compose --profile test rm -sf db_test > /dev/null 2>&1 || true
  return "$rc"
}

cmd_psql() {
  need_db
  case "${1:-migrate}" in
    migrate|app|report) compose exec db psql -U "tb_${1:-migrate}" -d ticketbus ;;
    *) die "tài khoản là migrate, app hoặc report" ;;
  esac
}

cmd_otp() {
  need_env
  compose_demo logs --no-log-prefix --since 10m backend 2>&1 | grep -F "OTP demo" | tail -5 \
    || echo "Chưa có mã nào trong 10 phút qua (chỉ bản demo mới ghi mã; bản dev hiện mã trên màn hình)."
}

cmd_backup() {
  need_db
  mkdir -p backups; chmod 700 backups
  local file ts uploads_file tmp
  tmp="$(mktemp backups/.dang-ghi.XXXXXX)"
  if ! compose exec -T db pg_dump -U postgres -Fc ticketbus > "$tmp"; then
    rm -f "$tmp"; die "sao lưu database không thành công."
  fi
  # ln không ghi đè, nên hai bản cùng một giây không đè nhau
  ts="$(date +%Y%m%d-%H%M%S)"
  file="backups/ticketbus-${ts}.dump"
  until ln "$tmp" "$file" 2> /dev/null; do
    sleep 1
    ts="$(date +%Y%m%d-%H%M%S)"
    file="backups/ticketbus-${ts}.dump"
  done
  rm -f "$tmp"
  uploads_file="backups/ticketbus-${ts}-uploads.tar.gz"
  if [ -n "$(compose ps -q --status running backend)" ]; then
    # Ảnh có giấy tờ của khách: chỉ chủ máy được đọc
    (umask 077; compose exec -T backend tar -czf - -C /app/uploads . > "$uploads_file") || {
      rm -f "$uploads_file"
      echo "Cảnh báo: không sao lưu được thư mục ảnh uploads." >&2
    }
  fi
  echo "Đã sao lưu: $file"
  [ -f "$uploads_file" ] && echo "Đã sao lưu ảnh: $uploads_file" || true
}

cmd_restore() {
  local file="${1:-}"
  [ -n "$file" ] || die "thiếu tên file, ví dụ: bash scripts/tb.sh restore backups/ten-file.dump"
  [ -f "$file" ] || die "không thấy file: $file"
  need_db
  compose exec -T db pg_restore --list < "$file" > /dev/null || die "file không phải bản sao lưu hợp lệ."
  local uploads_file="${file%.dump}-uploads.tar.gz"
  [ ! -f "$uploads_file" ] || tar -tzf "$uploads_file" > /dev/null || die "file ảnh $uploads_file bị hỏng."
  confirm "Sẽ thay toàn bộ dữ liệu hiện có bằng $file." KHOIPHUC
  cmd_backup
  # Khôi phục vào database tạm trước, thành công mới đổi tên, nên hỏng giữa chừng không mất dữ liệu đang có
  compose exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres \
    -c "SET client_min_messages = warning" -c "DROP DATABASE IF EXISTS ticketbus_new" -c "CREATE DATABASE ticketbus_new TEMPLATE template0 OWNER tb_migrate"
  if ! compose exec -T db pg_restore -U postgres --exit-on-error -d ticketbus_new < "$file"; then
    compose exec -T db psql -q -U postgres -d postgres -c "DROP DATABASE ticketbus_new"
    die "khôi phục không thành công, dữ liệu hiện có giữ nguyên."
  fi
  compose exec -T db psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres \
    -c "REVOKE ALL ON DATABASE ticketbus_new FROM PUBLIC" \
    -c "GRANT CONNECT ON DATABASE ticketbus_new TO tb_app, tb_report" \
    -c "DROP DATABASE ticketbus WITH (FORCE)" -c "ALTER DATABASE ticketbus_new RENAME TO ticketbus"
  # Bản sao lưu cũ có thể thiếu migration mới
  compose run --rm --no-deps migrate || die "đã khôi phục dữ liệu nhưng nâng cấp bảng không thành công."
  if [ -f "$uploads_file" ] && [ -n "$(compose ps -q --status running backend)" ]; then
    compose exec -T backend sh -c 'find /app/uploads -mindepth 1 -delete && tar -xzf - -C /app/uploads' < "$uploads_file"
    echo "Đã khôi phục ảnh từ $uploads_file"
  fi
  echo "Đã khôi phục từ $file"
}

cmd_load_places() {
  need_env
  need_db
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
  local parquet="${1:-data/raw/overture/hcm_places_2026-12-16.0.parquet}"
  local release="${2:-2026-12-16.0}"
  [ -f "$parquet" ] || die "không tìm thấy file parquet: $parquet"
  local py="python3"
  [ -x "$HOME/.venvs/ticketbus-etl/bin/python" ] && py="$HOME/.venvs/ticketbus-etl/bin/python"
  DB_HOST=127.0.0.1 DB_PORT="${DB_PORT:-5432}" DB_NAME=ticketbus DB_USER=tb_migrate DB_MIGRATE_PASSWORD="$DB_MIGRATE_PASSWORD" \
    "$py" data/etl/load_overture_places.py --parquet "$parquet" --release "$release"
}

cmd_load_routes() {
  need_env
  need_db
  compose run --rm --no-deps -v "$PWD/db:/app/db:ro" -v "$PWD/data/processed:/app/data/processed:ro" \
    migrate python seed/seed_osm_routes.py
}

cmd_load_timetables() {
  need_env
  need_db
  compose run --rm --no-deps -v "$PWD/db:/app/db:ro" -v "$PWD/data/raw/toidi:/app/data/raw/toidi:ro" \
    migrate python seed/load_timetables.py "$@"
}

cmd_reset() {
  need_env
  need_db
  confirm "Sẽ XÓA toàn bộ dữ liệu trong database TicketBus trên máy này (có sao lưu trước)." XOA
  cmd_backup
  compose down --volumes
  cmd_dev
}

command -v docker > /dev/null || die "chưa cài Docker."
action="${1:-}"; shift || true
if [ "${TB_AWS:-}" = 1 ]; then
  case "$action" in init|dev|demo|test|reset) die "không chạy '$action' trên máy chủ AWS." ;; esac
fi
case "$action" in
  init) cmd_init ;;
  dev) cmd_dev ;;
  demo) cmd_demo ;;
  stop) need_env; compose --profile test down ;;
  status) need_env; compose --profile test ps -a ;;
  test) cmd_test "$@" ;;
  otp) cmd_otp ;;
  logs) need_env; compose logs -f --tail 100 "$@" ;;
  psql) need_env; cmd_psql "$@" ;;
  backup) need_env; cmd_backup ;;
  restore) need_env; cmd_restore "$@" ;;
  load-places) cmd_load_places "$@" ;;
  load-routes) cmd_load_routes ;;
  load-timetables) cmd_load_timetables "$@" ;;
  reset) cmd_reset ;;
  ""|help|-h|--help) usage ;;
  *) usage; die "không có lệnh: $action" ;;
esac
