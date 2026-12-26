# DB04 · Địa điểm và đường tuyến

Thuộc: P02, P06 · Cần trước: DB02 · Quy tắc chung: [README](README.md)

- Migration: `Places`, `RouteShapes`, extension `unaccent`, `pg_trgm`, chỉ mục trigram cho cột tìm; tham số `JOURNEY_*` ở [journey-planning](../../docs/04-functions/journey-planning.md).
- Script trong `data/etl/`: tải Overture, lọc, nạp chạy lại được (idempotent). Khu vực đã thử: kinh độ 106,35–107,03, vĩ độ 10,35–11,17; bản `2026-12-16.0` cho file 79 MB, 503.824 dòng, tải khoảng 1 phút bằng `duckdb`.
- File tải về đặt ở `data/raw/overture/`, **không commit** (đã gitignore). Lệnh nạp thêm vào `scripts/tb.sh`.
- Đường tuyến của 5 tuyến mẫu lấy từ quan hệ OSM trong `data/raw/hcm_bus_raw.json` theo `osm_relation_id` ở `seed_routes.json`; ghép đoạn đúng chiều chạy, kiểm mọi trạm nằm gần đường.
- Test tự động dùng tập địa điểm nhỏ, không cần file Overture hay Internet.
- Xong khi: nạp hai lần ra cùng số dòng; tìm không dấu dùng chỉ mục (`EXPLAIN`); 10 đường tuyến (5 tuyến, 2 chiều) đúng chiều.
