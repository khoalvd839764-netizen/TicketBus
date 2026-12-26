#!/usr/bin/env bash
# Tạo bí mật ngẫu nhiên trong Parameter Store. Chạy một lần từ AWS CloudShell; không ghi đè giá trị đã có.
#   bash init-secrets.sh <tên miền>
set -euo pipefail
domain="${1:-}"
path="${PARAM_PATH:-/ticketbus/demo}"
[[ "$domain" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || { echo "Dùng: bash init-secrets.sh ten-mien.com" >&2; exit 1; }

have="$(aws ssm get-parameters-by-path --path "$path" --query 'Parameters[].Name' --output text | tr '\t' '\n')"
for name in POSTGRES_PASSWORD DB_MIGRATE_PASSWORD DB_APP_PASSWORD DB_REPORT_PASSWORD JWT_SECRET_KEY \
  HMAC_ENC_KEY CCCD_HASH_KEY DEVICE_CERT_PRIVATE_KEY DEV_OTP_TOKEN SEED_STAFF_PASSWORD; do
  if grep -qx "$path/$name" <<< "$have"; then echo "giữ nguyên  $name"; continue; fi
  bytes=24; [ "$name" != SEED_STAFF_PASSWORD ] || bytes=8
  aws ssm put-parameter --name "$path/$name" --type SecureString --value "$(openssl rand -hex "$bytes")" > /dev/null
  echo "đã tạo      $name"
done
aws ssm put-parameter --name "$path/SITE_ADDRESS" --type String --value "$domain" --overwrite > /dev/null
echo "tên miền    $domain"
