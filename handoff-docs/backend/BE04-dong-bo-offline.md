# BE04 · Đồng bộ lượt offline

Thuộc: P05 · Cần trước: BE03 · Quy tắc chung: [README](README.md)

- **Điểm nhấn của đề tài**, tách riêng khỏi [BE03](BE03-ca-chuyen-quet-online.md) để làm kỹ nhất.
- Làm: dữ liệu tải xuống theo phiên bản, nhận sự kiện từ hàng đợi (gồm bắt đầu/kết thúc chuyến), kiểm chuỗi băm HMAC (kết luận đứt chuỗi lúc kết ca), chỉnh lệch giờ, tính giá, ghi nợ, chặn, ghi `ReviewFlags` khi nghi vấn, vé lẻ bán lúc mất mạng ([offline-sync](../../docs/04-functions/offline-sync.md)).
- Máy đã thu hồi chỉ còn gửi được hàng đợi (chuyển từ BE03): xác thực bằng khóa máy, không cấp lại phiên thường.
- Nhận lượt muộn của ca đã đóng cưỡng bức, tính lại tiền phải nộp và mở lại ca lệch ([shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)).
- Lượt offline thành nợ hoặc thẻ bị khóa thì ghi thông báo cho khách bằng hàm của [BE00](BE00-khung-dang-nhap-tai-khoan.md).
- Xong khi: mọi tiêu chí nghiệm thu của `offline-sync` có test tự động trong gói và qua hết, dùng máy POS giả lập gửi sự kiện. Chạy với app thật ở [TS02](../test/TS02-offline-va-e2e-moc-1.md).
