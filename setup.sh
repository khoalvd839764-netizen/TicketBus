#!/usr/bin/env bash
# Nhap MapTiler API key (an khi go) va ghi vao config.js
set -e
cd "$(dirname "$0")"
read -rsp "Dan MapTiler API key roi Enter: " KEY; echo
[ -z "$KEY" ] && { echo "Key rong, huy."; exit 1; }
printf 'window.CONFIG={MAPTILER_KEY:"%s"};\n' "$KEY" > config.js
chmod 600 config.js
echo "Da luu config.js. Mo app bang: python3 -m http.server 8000"
