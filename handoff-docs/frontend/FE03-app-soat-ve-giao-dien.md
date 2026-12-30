# FE03 · App Soát vé, giao diện

Thuộc: P08 · Cần trước: FE00, FE01 · Quy tắc chung: [README](README.md)

- **Đối chiếu:** ảnh và số đo từng khung ở [figma](../../docs/07-ui-ux/figma/README.md), nhóm FE03 (35 khung).
- Khung (35 khung, đủ trang POS): A1–A7 · B1–B8 · C1–C5 · D1–D6 · E1–E4 · F1–F5. C2, E2 (trẻ em) và B5 (lịch trình chuyến) chạy bản giả lập tới khi có BE13, BE09.
- Máy mới: A6 (chờ duyệt, app tự hỏi lại), A7 (không được duyệt) ([device-enrollment](../../docs/04-functions/device-enrollment.md)).
- Sự cố xe: F1 → F5, E3 → E4 ([scan-ticket](../../docs/04-functions/scan-ticket.md)). D6 hỏi lại khi bán từ 2 vé. B8 cảnh báo xe đã chạy ngược chiều.
- Biên lai (D4) và phiếu kết ca (F4) hiện trên màn hình, không cần máy in; D5 mở bằng công tắc giả lập ở bản dev.
- Quét QR và CCCD bằng camera thật; NFC dùng nút giả lập, code đọc thẻ thật ở [FE05](FE05-khoa-thiet-bi-qr-that.md).
- Khung ngắm và dòng nhắc cố định: mức cơ bản ở [scan-ticket](../../docs/04-functions/scan-ticket.md) mục "Hướng dẫn đưa mã vào camera"; mức đầy đủ là B7, chỉ làm khi [FE05](FE05-khoa-thiet-bi-qr-that.md) thấy thư viện hỗ trợ.
- Kết quả quét có âm thanh khác nhau cho Xanh, Đỏ, Vàng (`NFR-UX-01`).
- Xong khi: đủ 35 khung khớp Figma, trừ B7 khi FE05 kết luận thư viện quét không hỗ trợ, chữ to 130% không vỡ; chạy trọn luồng mở ca → quét Xanh/Đỏ/Vàng → bán vé lẻ → kết ca bằng bản giả lập của FE01.
