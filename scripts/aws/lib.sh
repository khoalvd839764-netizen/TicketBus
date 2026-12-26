# shellcheck shell=bash
# Phần dùng chung của các script chạy trên EC2. Không chạy trực tiếp.
export TB_ROOT="${TB_ROOT:-/opt/ticketbus}"
export TB_AWS=1

die() { echo "Lỗi: $*" >&2; exit 1; }

# config do bootstrap.sh ghi: AWS_REGION, ACCOUNT_ID, BUCKET, PARAM_PATH
[ -f "$TB_ROOT/config" ] || die "chưa có $TB_ROOT/config, chạy bootstrap.sh trước."
set -a
# shellcheck disable=SC1091
. "$TB_ROOT/config"
set +a
export AWS_DEFAULT_REGION="$AWS_REGION"

SECRET_NAMES="POSTGRES_PASSWORD DB_MIGRATE_PASSWORD DB_APP_PASSWORD DB_REPORT_PASSWORD JWT_SECRET_KEY HMAC_ENC_KEY CCCD_HASH_KEY DEVICE_CERT_PRIVATE_KEY DEV_OTP_TOKEN SEED_STAFF_PASSWORD SITE_ADDRESS"
export SECRET_NAMES
