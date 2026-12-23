# FE14 · Màn tìm địa điểm và gợi ý tuyến

Thuộc: P07 · Cần trước: BE15 · Quy tắc chung: [README](README.md)

- Kiểu và giả lập cho [moc-4 mục 2](../../docs/06-api/moc-4.md). Quy tắc: [journey-planning](../../docs/04-functions/journey-planning.md).
- Màn: ô tìm điểm đi/đến, chấm điểm trên bản đồ, danh sách phương án, chi tiết phương án có bản đồ và từng chặng. Vào từ màn M1.
- Bỏ `DEFAULT_ROUTE_COORDS` ở `src/app/routes/index.tsx`: nhãn tuyến đang đặt theo tọa độ gõ sẵn, thay bằng đường tuyến và trạm thật.
- Bản đồ chạy trong WebView: tên địa điểm là dữ liệu ngoài, phải thoát ký tự (kể cả `<`) trước khi đưa vào HTML. Leaflet đóng gói theo app thay vì tải từ `unpkg.com`.
- Ghi nguồn Overture Maps và OpenStreetMap.
- Chưa có khung Figma: dựng theo component sẵn có.
- Xong khi: chạy trọn luồng tìm → chọn → xem phương án trên máy ảo; đủ trạng thái đang tải, rỗng, lỗi, mất mạng; chữ 130% không vỡ.
