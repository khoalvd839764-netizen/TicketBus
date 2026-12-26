#!/usr/bin/env bash
# Cài máy EC2 Ubuntu 24.04 lần đầu: swap, Docker, AWS CLI, sao lưu hằng đêm. Chạy lại không hỏng.
# Chạy bằng root: bash bootstrap.sh <region> <account-id> <bucket>
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "Phải chạy bằng root (sudo)." >&2; exit 1; }
[ $# = 3 ] || { echo "Dùng: bash bootstrap.sh <region> <account-id> <bucket>" >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive

if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile
fi
grep -q "^/swapfile " /proc/swaps || swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

if ! command -v docker > /dev/null; then
  apt-get update -q && apt-get install -yq ca-certificates curl
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  # shellcheck disable=SC1091
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -q && apt-get install -yq docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
command -v aws > /dev/null || snap install aws-cli --classic

install -d -m 0700 /opt/ticketbus /opt/ticketbus/releases /opt/ticketbus/backups
cat > /opt/ticketbus/config <<CFG
AWS_REGION=$1
ACCOUNT_ID=$2
BUCKET=$3
PARAM_PATH=/ticketbus/demo
CFG

cat > /etc/systemd/system/ticketbus-backup.service <<'UNIT'
[Unit]
Description=Sao luu TicketBus len S3
After=docker.service
[Service]
Type=oneshot
Environment=HOME=/root
Environment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin
ExecStart=/bin/bash /opt/ticketbus/current/scripts/aws/backup.sh
UNIT
cat > /etc/systemd/system/ticketbus-backup.timer <<'UNIT'
[Unit]
Description=Sao luu TicketBus hang dem
[Timer]
OnCalendar=*-*-* 02:30:00 Asia/Ho_Chi_Minh
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now ticketbus-backup.timer
echo "Máy đã sẵn sàng."
