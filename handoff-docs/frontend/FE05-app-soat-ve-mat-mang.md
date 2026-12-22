# FE05 · App Soát vé, chạy khi mất mạng

Thuộc: P08 · Cần trước: FE04, DB04 · Quy tắc chung: [README](README.md)

- Làm: hàng đợi SQLite, blacklist cục bộ, chống quẹt trùng, chuyển chế độ ([online-offline](../../docs/00-architecture/online-offline.md), [offline-sync](../../docs/04-functions/offline-sync.md)). Có thể thử hết với bản giả lập của FE02.
- Xong khi: tắt mạng vẫn quét và ghi được, tắt mở app không mất lượt, có mạng lại thì gửi đủ và không trùng; nạp thử 50.000 lượt chờ vẫn quét được; có unit test cho phần này.
- Đây là điểm nhấn của đề tài, không gộp vào FE04.
