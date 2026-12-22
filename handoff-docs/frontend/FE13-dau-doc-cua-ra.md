# FE13 · Đầu đọc cửa ra

Thuộc: P08 · Cần trước: FE05, FE12 · Quy tắc chung: [README](README.md)

- Cùng app `mobile/pos`, mở theo loại máy trong chứng chỉ: P1–P5 · Q1–Q5. Không có ca, không bán vé.
- Luồng: [scan-ticket](../../docs/04-functions/scan-ticket.md) mục "Đầu đọc cửa ra". P1 chọn xe trong danh sách xe của đơn vị.
- Chạm thẻ kiểm bằng nút giả lập, chưa có thiết bị NFC để thử.
- Gửi vị trí xe khi có mạng, dùng lại phần đã viết ở [FE08](FE08-app-hanh-khach-mo-rong.md).
- Hướng dẫn đưa mã cho khách tự quẹt: chữ to, dùng lại kết quả của [FE12](FE12-khoa-thiet-bi-qr-that.md); hiện trên P2, khác với Q5 (đã thử mà không đọc được).
- Dùng lại hàng đợi của [FE05](FE05-app-soat-ve-mat-mang.md), thêm lịch phân công của xe trong ngày.
- Xong khi: quẹt xuống được hoàn chênh, kể cả khi đầu đọc mất mạng; không trường hợp nào hiện Đỏ chặn khách.
