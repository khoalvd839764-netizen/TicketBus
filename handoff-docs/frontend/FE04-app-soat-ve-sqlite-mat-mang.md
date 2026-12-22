# FE04 · App Soát vé, SQLite và chạy khi mất mạng

Thuộc: P08 · Cần trước: FE03 · Quy tắc chung: [README](README.md)

- **Điểm nhấn của đề tài**, tách riêng khỏi giao diện POS (`FE03`).
- SQLite cục bộ: cấu trúc bảng và migration phiên bản theo [sqlite-pos](../../docs/05-database/sqlite-pos.md) (phần chuyến dự kiến mở rộng ở mốc 2, đầu đọc cửa ra ở mốc 3); dữ liệu tải xuống theo [online-offline](../../docs/00-architecture/online-offline.md) mục Đồng bộ.
- Xử lý offline: hàng đợi chỉ thêm (có chuỗi băm HMAC và số thứ tự sự kiện), blacklist cục bộ, anti-passback theo chuyến, chuyển chế độ Online/Offline (hạn chờ 700 ms, timeout ngầm 2 giây, Circuit Breaker N = 3, health check 10 giây / 2 lần < 300 ms) theo [offline-sync](../../docs/04-functions/offline-sync.md). Thử hết được với bản giả lập của FE01.
- Xong khi: tắt mạng vẫn quét và ghi được; tắt app đột ngột giữa lúc ghi không hỏng dữ liệu, số thứ tự không nhảy; nâng phiên bản app không mất hàng đợi; có mạng lại gửi đủ và không trùng; nạp thử 50.000 lượt chờ vẫn quét được; có unit test cho toàn bộ phần này.
