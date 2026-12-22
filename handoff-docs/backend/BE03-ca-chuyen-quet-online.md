# BE03 · Phân ca, mở ca, chuyến, quét online và bán vé lẻ

Thuộc: P05 · Cần trước: BE01, BE02 · Quy tắc chung: [README](README.md)

- Ca và chuyến: Quản lý đơn vị phân ca cơ bản (`scheduling`, sinh ca và ràng buộc đầy đủ ở [BE09](BE09-lich-chay-dieu-do-ho-tro-do-dong.md)); POS lấy ca được phân, mở ca, bắt đầu/kết thúc chuyến, kết ca; Quản lý đơn vị đóng ca cưỡng bức khi POS hỏng/mất (thu hồi máy cũ, ca vẫn qua bước nộp tiền); kết thúc chuyến có lựa chọn "Xe gặp sự cố", lượt `VEHICLE_TRANSFER` (`pos_ops`, [shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)).
- Quét online & bán vé lẻ (`pos_ops`): một endpoint nhận lượt quét QR, thẻ, CCCD, lượt thủ công, trả Xanh/Đỏ/Vàng kèm lý do ([scan-ticket](../../docs/04-functions/scan-ticket.md)); vé lẻ là lượt `CASH` có số biên lai (không cần máy in); ID lượt (UUIDv7) do POS sinh, gửi lại trả kết quả cũ; quét + trừ tiền nằm trong một giao dịch DB.
- API lịch sử chuyến và chi tiết lượt của khách (L1, L2): trạng thái, `fare_rule_applied` ([đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md)).
- Xong khi: đóng cưỡng bức xong thì mở được ca mới, máy cũ chỉ còn gửi được hàng đợi; máy chưa duyệt hoặc chưa phân ca không mở được ca; một người không mở hai ca; còn lượt chưa gửi không kết ca được; quét online trả lời dưới 700 ms; quét lại trong cùng chuyến báo Vàng và không trừ tiền.
