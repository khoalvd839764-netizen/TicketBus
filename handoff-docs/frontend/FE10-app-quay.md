# FE10 · App Quầy

Thuộc: P09 · Cần trước: FE01, FE02 · Quy tắc chung: [README](README.md)

- `mobile/counter`, máy tính bảng ngang: U1–U6 · V1–V7 · W1–W4 · X1–X3. V4 (chọn lý do) là màn đầu khi phục vụ khách.
- Quy tắc: [card-lifecycle](../../docs/04-functions/card-lifecycle.md), [shift-reconciliation](../../docs/04-functions/shift-reconciliation.md), tra cứu khách ở [03-rbac](../../docs/03-rbac/README.md).
- Thêm màn "Máy chờ duyệt" ([device-enrollment](../../docs/04-functions/device-enrollment.md)); Figma chưa vẽ, dựng theo U6.
- Chạm thẻ dùng lại phần NFC của [FE12](FE12-khoa-thiet-bi-qr-that.md); kiểm bằng nút giả lập vì chưa có thiết bị. Khóa máy quầy dùng lại phần của [FE12](FE12-khoa-thiet-bi-qr-that.md).
- Xong khi: ca xe kết ở POS được thu ngân nhận tiền ở quầy, lệch thì hiện ở Web Admin; số phải nộp không hiện trước khi nhập số đếm được; mất mạng thì khóa mọi nút dính tới tiền.
