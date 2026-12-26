#!/usr/bin/env bash
# Đưa một commit lên máy này. SSM document `ticketbus-deploy` tải bản phát hành rồi gọi:
#   bash releases/<sha>/scripts/aws/deploy.sh <sha> [yes: nạp dữ liệu mẫu]
# Hỏng thì tự quay về bản trước. Migration không tự hạ.
set -euo pipefail
sha="${1:-}"; seed="${2:-no}"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "Lỗi: mã commit không hợp lệ." >&2; exit 1; }
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
# shellcheck source=scripts/aws/lib.sh
. scripts/aws/lib.sh
release="$TB_ROOT/releases/$sha"
[ "$(pwd -P)" = "$(readlink -f "$release")" ] || die "phải chạy từ $release."

exec 9> "$TB_ROOT/deploy.lock"
flock -n 9 || die "đang có một lượt deploy khác."

registry="$ACCOUNT_ID.dkr.ecr.$AWS_REGION.amazonaws.com"
previous="$(readlink -f "$TB_ROOT/current" 2> /dev/null || true)"
[ -d "$previous" ] || previous=""

compose() { docker compose -p "${COMPOSE_PROJECT_NAME:-ticketbus}" -f docker-compose.yml -f docker-compose.aws.yml "$@"; }

start() { # chạy trong thư mục của bản cần bật
  # Luôn tạo lại gateway và caddy: chúng không tự đọc file cấu hình mới
  compose up -d --no-deps --wait --wait-timeout 120 backend web &&
    compose up -d --no-deps --force-recreate --wait --wait-timeout 60 gateway &&
    compose up -d --no-deps --force-recreate --wait --wait-timeout 60 caddy || return 1
  # Thiếu dịch vụ đi bộ thì app vẫn chạy, nên không quay về bản cũ. Bản cũ chưa có dịch vụ này
  if [[ " $(compose config --services | xargs) " == *" osrm "* ]]; then
    compose up -d --no-deps osrm || echo "Cảnh báo: chưa bật được dịch vụ đi bộ (osrm)." >&2
  fi
}

rollback() {
  trap - ERR
  echo "Deploy $sha hỏng." >&2
  compose logs --tail 40 migrate backend >&2 || true
  if [ -n "$previous" ] && [ "$previous" != "$(readlink -f "$release")" ]; then
    echo "Quay về $(basename "$previous")..." >&2
    # Không chạy lại migrate của bản cũ: nó không biết migration mới
    if (cd "$previous" && start); then echo "Đã quay về bản trước." >&2; else echo "Quay về KHÔNG thành công, cần xử lý tay." >&2; fi
  fi
  exit 1
}

echo "1/5 Lấy bí mật"
params="$(aws ssm get-parameters-by-path --path "$PARAM_PATH" --with-decryption --query 'Parameters[].[Name,Value]' --output text)"
umask 077
: > .env
for name in $SECRET_NAMES; do
  value="$(awk -F'\t' -v n="$PARAM_PATH/$name" '$1 == n { print $2 }' <<< "$params")"
  # Chỉ nhận ký tự an toàn, vì .env được cả shell lẫn Compose đọc
  [[ "$value" =~ ^[A-Za-z0-9._-]+$ ]] || die "tham số $name thiếu hoặc có ký tự lạ."
  echo "$name=$value" >> .env
done
{ echo "APP_ENV=demo"; echo "IMAGE_PREFIX=$registry/ticketbus"; echo "IMAGE_TAG=$sha"
  echo "DOWNLOADS_DIR=$TB_ROOT/downloads"; } >> .env
ln -sfn "$TB_ROOT/backups" backups

echo "2/5 Tải image và APK"
mkdir -p "$TB_ROOT/downloads"
# --exact-timestamps: bản APK mới hay trùng dung lượng bản cũ, mặc định sync sẽ bỏ qua
aws s3 sync --only-show-errors --delete --exact-timestamps "s3://$BUCKET/downloads/" "$TB_ROOT/downloads/"
# nginx trong container chạy bằng tài khoản khác, phải đọc được
chmod -R a+rX "$TB_ROOT/downloads"
aws ecr get-login-password | docker login --username AWS --password-stdin "$registry" > /dev/null
compose --profile seed pull -q

if [ -n "$previous" ]; then
  echo "3/5 Sao lưu trước khi đổi"
  bash "$previous/scripts/aws/backup.sh"
else
  echo "3/5 Lần đầu, chưa có gì để sao lưu"
fi

trap rollback ERR
echo "4/5 Cập nhật database"
compose up -d --wait --wait-timeout 120 db
compose run --rm --no-deps migrate
if [ "$seed" = yes ]; then compose run --rm --no-deps seed; fi

echo "5/5 Bật bản mới"
start
ln -sfn "$release" "$TB_ROOT/current"
trap - ERR

# Giữ 3 bản gần nhất; image cũ kéo lại được từ ECR
find "$TB_ROOT/releases" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' | sort -rn | tail -n +4 | cut -d' ' -f2- |
  while IFS= read -r old; do [ "$old" = "$previous" ] || rm -rf -- "$old"; done
# Chỉ xóa image TicketBus không thuộc bản này hay bản trước
docker images "$registry/ticketbus/*" --format '{{.Repository}}:{{.Tag}}' |
  while IFS= read -r image; do
    case "${image##*:}" in "$sha"|"$(basename "$previous")") ;; *) docker rmi "$image" > /dev/null || true ;; esac
  done
echo "Đã deploy $sha."
