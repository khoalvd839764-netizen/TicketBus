# FE03 · App Soát vé, giao diện

Thuộc: P08 · Cần trước: FE00, FE01 · Quy tắc chung: [README](README.md)

- Khung (28 khung, đủ trang POS): A1–A5 · B1–B6 · C1–C5 · D1–D5 · E1–E3 · F1–F4. C2, E2 (trẻ em) và B5 (lịch trình chuyến) chạy bản giả lập tới khi có BE13, BE09.
- Thêm màn "Máy chờ duyệt" ([device-enrollment](../../docs/04-functions/device-enrollment.md), chi tiết ở [.temp/chinh-figma.md](../../.temp/chinh-figma.md) mục 5); Figma chưa vẽ, dựng theo A4.
- F1 thêm lựa chọn "Xe gặp sự cố"; E3 thêm lý do "Chuyển xe do sự cố" ([scan-ticket](../../docs/04-functions/scan-ticket.md)); D2 hỏi lại khi bán nhiều vé. Figma chưa vẽ.
- Biên lai (D4) và phiếu kết ca (F4) hiện trên màn hình, không cần máy in; D5 mở bằng công tắc giả lập ở bản dev.
- Quét QR và CCCD bằng camera thật; NFC dùng nút giả lập, code đọc thẻ thật ở [FE05](FE05-khoa-thiet-bi-qr-that.md).
- Khung ngắm và dòng nhắc cố định: mức cơ bản ở [scan-ticket](../../docs/04-functions/scan-ticket.md) mục "Hướng dẫn đưa mã vào camera" và [.temp/chinh-figma.md](../../.temp/chinh-figma.md) mục 7.
- Kết quả quét có âm thanh khác nhau cho Xanh, Đỏ, Vàng (`NFR14`).
- Xong khi: đủ 28 khung + màn "Máy chờ duyệt" khớp Figma, chữ to 130% không vỡ; chạy trọn luồng mở ca → quét Xanh/Đỏ/Vàng → bán vé lẻ → kết ca bằng bản giả lập của FE01.
