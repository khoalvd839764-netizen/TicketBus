# FE11 · App Quầy và Đầu đọc cửa ra

Thuộc: P08, P09 · Cần trước: FE05, FE08 · Quy tắc chung: [README](README.md)

- **App Quầy (`mobile/counter`, máy tính bảng ngang, 20 khung):** U1–U6 · V1–V7 · W1–W4 · X1–X3. V4 (chọn lý do) là màn đầu khi phục vụ khách. Thêm màn "Máy chờ duyệt" dựng theo U6 ([device-enrollment](../../docs/04-functions/device-enrollment.md), [.temp/chinh-figma.md](../../.temp/chinh-figma.md) mục 5). Dùng lại phần đọc NFC và khóa máy từ [FE05](FE05-khoa-thiet-bi-qr-that.md) (kiểm NFC bằng nút giả lập vì chưa có thiết bị). Quy tắc: [card-lifecycle](../../docs/04-functions/card-lifecycle.md), [shift-reconciliation](../../docs/04-functions/shift-reconciliation.md), [03-rbac](../../docs/03-rbac/README.md).
- **Đầu đọc cửa ra (10 khung, cùng app `mobile/pos` mở theo loại máy trong chứng chỉ):** P1–P5 · Q1–Q5. Không có ca, không bán vé; P1 chọn xe của đơn vị; dùng lại hàng đợi SQLite của [FE04](FE04-app-soat-ve-sqlite-mat-mang.md) (thêm lịch xe trong ngày), gửi vị trí xe của [FE08](FE08-api-moc-2-app-hanh-khach-mo-rong.md), hướng dẫn đưa mã chữ to trên P2 ([.temp/chinh-figma.md](../../.temp/chinh-figma.md) mục 7, dùng kết quả của FE05). Quy tắc: [scan-ticket](../../docs/04-functions/scan-ticket.md) mục "Đầu đọc cửa ra".
- W4 (trả thẻ) hiện số chi, số giữ lại trong ví và hỏi khách đồng ý.
- Làm và báo xong từng phần, App Quầy trước, đầu đọc sau.
- Xong khi: ca xe kết ở POS được thu ngân nhận tiền ở quầy (không hiện số phải nộp trước khi nhập số đếm), lệch hiện ở Web Admin, mất mạng khóa mọi nút dính tới tiền; quẹt đầu đọc cửa ra được hoàn chênh kể cả khi mất mạng và không trường hợp nào hiện Đỏ chặn khách.
