# BE07 · Quét vé khi có mạng, bán vé lẻ

Thuộc: P05 · Cần trước: BE02, BE04, BE06 · Quy tắc chung: [README](README.md)

- Làm: một endpoint nhận lượt quét QR, thẻ, CCCD, lượt thủ công; trả Xanh, Đỏ, Vàng kèm lý do ([scan-ticket](../../docs/04-functions/scan-ticket.md)).
- Vé lẻ là lượt `CASH`, mỗi vé một số biên lai, không cần máy in.
- API lịch sử chuyến và chi tiết lượt của khách (L1, L2): trạng thái, quy tắc giá đã áp ([đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md)).
- ID lượt do POS sinh; gửi lại cùng ID trả kết quả cũ.
- Xong khi: trả lời dưới 700 ms; quét lại trong cùng chuyến báo Vàng và không trừ tiền.
