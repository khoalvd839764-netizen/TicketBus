#!/usr/bin/env bash
# Lệnh chạy TicketBus bằng Docker. Chi tiết: docs/09-deployment/docker.md
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

usage() {
  cat <<'TXT'
Dùng: bash scripts/tb.sh <lệnh>
  init              tạo .env, sinh mật khẩu; không ghi đè giá trị đã có
  dev               bật bản để code
  stop              tắt, giữ nguyên dữ liệu
  status            xem tình trạng
  test              bật db_test, chạy migrate + test backend, rồi tắt db_test
  logs [dịch vụ]    xem log, Ctrl+C để thoát
  psql [tài khoản]  mở database: migrate (mặc định), app, report
  backup            sao lưu database vào backups/
  restore <file>    khôi phục, thay toàn bộ dữ liệu hiện có
  reset             XÓA hết dữ liệu và tạo lại; tự sao lưu trước
TXT
}

die() { echo "Lỗi: $*" >&2; exit 1; }

compose() { docker compose -f docker-compose.yml -f docker-compose.dev.yml "$@"; }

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
  compose up -d
  compose up -d --wait db backend gateway
  compose ps -a
}

cmd_test() {
  need_env
  set -a
  # shellcheck disable=SC1091
  . ./.env
  set +a
  local rc=0
  compose --profile test up -d --wait db_test
  compose --profile test run --rm --no-deps \
    -e DB_HOST=db_test \
    -e DB_PORT=5432 \
    -e DB_NAME=ticketbus \
    -e DB_MIGRATE_PASSWORD="$DB_MIGRATE_PASSWORD" \
    migrate alembic upgrade head || rc=$?
  if [ "$rc" -eq 0 ]; then
    compose --profile test run --rm --no-deps \
      -e APP_ENV=dev \
      -e DB_HOST=db_test \
      -e DB_PORT=5432 \
      -e DB_NAME=ticketbus \
      -e DB_MIGRATE_PASSWORD="$DB_MIGRATE_PASSWORD" \
      -e DB_APP_PASSWORD="$DB_APP_PASSWORD" \
      -e DB_REPORT_PASSWORD="$DB_REPORT_PASSWORD" \
      -e JWT_SECRET_KEY="$JWT_SECRET_KEY" \
      backend pytest -o cache_dir=/tmp/pytest_cache -v tests/ || rc=$?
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

cmd_backup() {
  need_db
  mkdir -p backups; chmod 700 backups
  local file tmp
  tmp="$(mktemp backups/.dang-ghi.XXXXXX)"
  if ! compose exec -T db pg_dump -U postgres -Fc ticketbus > "$tmp"; then
    rm -f "$tmp"; die "sao lưu không thành công."
  fi
  # ln không ghi đè, nên hai bản cùng một giây không đè nhau
  file="backups/ticketbus-$(date +%Y%m%d-%H%M%S).dump"
  until ln "$tmp" "$file" 2> /dev/null; do
    sleep 1; file="backups/ticketbus-$(date +%Y%m%d-%H%M%S).dump"
  done
  rm -f "$tmp"
  echo "Đã sao lưu: $file"
}

cmd_restore() {
  local file="${1:-}"
  [ -n "$file" ] || die "thiếu tên file, ví dụ: bash scripts/tb.sh restore backups/ten-file.dump"
  [ -f "$file" ] || die "không thấy file: $file"
  need_db
  compose exec -T db pg_restore --list < "$file" > /dev/null || die "file không phải bản sao lưu hợp lệ."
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
  echo "Đã khôi phục từ $file"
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
case "$action" in
  init) cmd_init ;;
  dev) cmd_dev ;;
  stop) need_env; compose --profile test down ;;
  status) need_env; compose --profile test ps -a ;;
  test) cmd_test ;;
  logs) need_env; compose logs -f --tail 100 "$@" ;;
  psql) need_env; cmd_psql "$@" ;;
  backup) need_env; cmd_backup ;;
  restore) need_env; cmd_restore "$@" ;;
  reset) cmd_reset ;;
  ""|help|-h|--help) usage ;;
  *) usage; die "không có lệnh: $action" ;;
esac
