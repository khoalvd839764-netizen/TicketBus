# BE03 · Ví, sổ cái, nạp tiền giả lập

Thuộc: P04 · Cần trước: BE01 · Quy tắc chung: [README](README.md)

- Lệnh nạp nằm ở `PaymentOrders`; chỉ khi thành công mới ghi sổ cái.
- Làm: số dư từ sổ cái, nạp qua cổng giả lập (đang xử lý, thành công, thất bại, trả lời trễ), nợ và tự trừ nợ khi nạp, lịch sử ví ([đặc tả mục 4, 5, 8.12](../../docs/00-dac-ta-tong-quan.md)).
- Xong khi: hai lệnh trừ tiền cùng lúc không làm sai số dư; cổng gọi lại hai lần cùng mã giao dịch chỉ cộng một lần.
