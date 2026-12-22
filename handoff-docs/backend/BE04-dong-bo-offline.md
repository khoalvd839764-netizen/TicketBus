# BE04 · Đồng bộ lượt offline

Thuộc: P05 · Cần trước: BE03 · Quy tắc chung: [README](README.md)

- **Điểm nhấn của đề tài**, tách riêng khỏi [BE03](BE03-ca-chuyen-quet-online.md) để làm kỹ nhất.
- Làm: dữ liệu tải xuống theo phiên bản, nhận sự kiện từ hàng đợi (gồm bắt đầu/kết thúc chuyến), kiểm chuỗi băm HMAC (kết luận đứt chuỗi lúc kết ca), chỉnh lệch giờ, tính giá, ghi nợ, chặn, ghi `ReviewFlags` khi nghi vấn, vé lẻ bán lúc mất mạng ([offline-sync](../../docs/04-functions/offline-sync.md)).
- Xong khi: đạt mọi tiêu chí nghiệm thu của `offline-sync`; kịch bản offline trong [TS02](../test/TS02-offline-va-e2e-moc-1.md) qua hết.
