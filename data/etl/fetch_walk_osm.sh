#!/usr/bin/env bash
# Tải bản OpenStreetMap Việt Nam từ Geofabrik (khoảng 340 MB), cắt lấy lối đi quanh TP.HCM cho dịch vụ đi bộ.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
url=https://download.geofabrik.de/asia/vietnam-latest.osm.pbf
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/vn.osm.pbf" "$url"
curl -fsSL "$url.md5" | awk '{print $1 "  vn.osm.pbf"}' > "$tmp/vn.md5"
(cd "$tmp" && md5sum -c vn.md5)
# Rộng hơn khu vực phục vụ (SERVICE_BBOX) một chút để không cụt đường ở rìa
docker run --rm -v "$tmp:/w" -w /w debian:trixie-slim sh -ec '
  apt-get update -qq > /dev/null; apt-get install -y -qq osmium-tool > /dev/null 2>&1
  osmium extract -b 106.33,10.33,107.05,11.19 vn.osm.pbf -o hcm.osm.pbf
  osmium tags-filter hcm.osm.pbf w/highway r/type=restriction w/route=ferry -o walk.osm.pbf
  osmium cat walk.osm.pbf -o out.osm.pbf -f pbf,add_metadata=false
  chown -R '"$(id -u):$(id -g)"' /w'
install -m 644 "$tmp/out.osm.pbf" data/processed/walk_hcm.osm.pbf
echo "Xong. Dựng lại: bash scripts/tb.sh dev"
