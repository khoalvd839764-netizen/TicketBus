# BE15 · Tìm địa điểm và gợi ý tuyến

Thuộc: P04, P06 · Cần trước: DB04 · Quy tắc chung: [README](README.md)

- Làm: 3 API ở [moc-4 mục 2](../../docs/06-api/moc-4.md). Quy tắc: [journey-planning](../../docs/04-functions/journey-planning.md).
- `route_crowding` tìm địa điểm và dựng phương án; `fare_wallet` gắn giá bằng hàm tính giá đang có. `test_architecture.py` phải còn xanh.
- Đồ thị trạm giữ trong bộ nhớ, dựng lại khi sang ngày hoặc tuyến đổi, vì `RouteStops` có ngày hiệu lực.
- Kiểm nhật ký nginx và backend không ghi thân yêu cầu.
- Xong khi: đạt tiêu chí của `journey-planning`; đo và ghi lại p95 của tìm địa điểm và tìm tuyến trên dữ liệu đã nạp đủ.
