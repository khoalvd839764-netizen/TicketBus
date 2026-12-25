## Nạp ví bằng VietQR, khách tự xác nhận; màn tài khoản nhận tiền
- Ngày: 2026-12-24 · Gói: P04, P07, P10 · Trạng thái: xong, chưa commit

### Quyết định và lý do
- Người dùng chốt: tạm dùng VietQR tự xác nhận để demo, vận hành thật mới chuyển cổng có webhook ([đặc tả](../../docs/00-dac-ta-tong-quan.md), mục Nạp tiền).
- Người dùng chốt có màn nhập trên Web Admin; đổi tài khoản phải qua duyệt ([change-approval](../../docs/04-functions/change-approval.md), loại `PAYEE`). Không còn biến `VIETQR_*`.
- Khi làm cổng thật: payOS đề xuất (cá nhân đăng ký bằng CCCD, có API tạo đơn và webhook ký HMAC-SHA256, không có sandbox); SePay dự phòng; MoMo chưa đọc được tài liệu chính thức. Máy dev nhận webhook cần tunnel HTTPS, chỉ mở đường webhook.

### Kiểm tra
- Test backend 435/435 (gồm soạn, duyệt, nạp theo tài khoản mới), test giao diện và typecheck đạt.
- Tablet: trọn luồng nạp đạt với tài khoản giả (bản trước, cùng màn app). Web Admin: màn mới chỉ kiểm ở chế độ giả lập, chưa đi trên server thật.

### Còn lại, rủi ro, câu hỏi mở
- Bất kỳ khách nào bấm xác nhận là có tiền trong ví: chỉ dùng demo, `APP_ENV` phải là `dev` hoặc `demo`.
- Database dev đã có tài khoản nhận tiền được duyệt (người dùng cung cấp, không ghi ở đây); tablet hiện đúng mã QR. Người dùng đã quét mã bằng app ngân hàng, hiện đúng.
- Database dev: mật khẩu `ql.trungtam`, `admin1` đã đặt lại theo `SEED_STAFF_PASSWORD` (người dùng cho phép).
- Giữ số dư ví tiền thật có thể thuộc quy định trung gian thanh toán (NĐ 52/2024).
