#!/usr/bin/env bash
# Kiểm cú pháp cấu hình nginx, Caddy, Compose và shell. CI gọi; chạy tay cũng được.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

docker run --rm -v "$PWD/gateway/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$PWD/gateway/aws/realip.conf:/etc/nginx/conf.d/00-realip.conf:ro" nginx:1.27.4-alpine nginx -t
docker run --rm -e SITE_ADDRESS=example.com -v "$PWD/gateway/aws/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2.11.9-alpine caddy validate --config /etc/caddy/Caddyfile

# Giá trị giả, chỉ để Compose dựng được cấu hình
tmp="$(mktemp)"; trap 'rm -f "$tmp"' EXIT
grep -oE '^[A-Z][A-Z0-9_]*=' .env.example | sed 's/$/1/' > "$tmp"
printf 'IMAGE_PREFIX=x\nIMAGE_TAG=x\nSITE_ADDRESS=example.com\nSEED_STAFF_PASSWORD=x\n' >> "$tmp"
docker compose --env-file "$tmp" -f docker-compose.yml config -q
docker compose --env-file "$tmp" -f docker-compose.yml -f docker-compose.dev.yml --profile test config -q
docker compose --env-file "$tmp" -f docker-compose.yml -f docker-compose.aws.yml --profile seed config -q

docker run --rm -v "$PWD:/r:ro" -w /r koalaman/shellcheck:v0.12.0 -x \
  scripts/tb.sh scripts/apk.sh scripts/check-config.sh scripts/aws/*.sh
echo "Cấu hình đạt."
