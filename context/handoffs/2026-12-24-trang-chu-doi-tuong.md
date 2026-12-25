## App Hành khách: Trang chủ, Đối tượng ưu tiên, Tài khoản
- Ngày: 2026-12-24 · Gói: P07, P03 · Trạng thái: xong, chưa commit

### Quyết định và lý do
- Bố cục: [07-ui-ux](../../docs/07-ui-ux/README.md) mục "App Hành khách: Trang chủ và phần thêm ngoài khung". Bản đầu (chèn thêm thẻ vào khung H1) bị người dùng chê, đã thay bằng hướng A. Không thêm tab thứ 6 vì lệch nút Mã QR ở giữa.
- Hướng B (bản đồ, trạm gần bạn) không chọn.
- Kính mờ đã áp cho cả App Hành khách; người dùng bảo làm app khách trước, POS, Quầy, Nhân viên chờ. Khi áp cho POS phải giữ nguyên màn Xanh, Đỏ, Vàng.
- Kiểm cỡ điện thoại bằng máy ảo `Medium_Phone_API_37.2` (cả 360×640dp chữ 1,3 lần); đăng nhập bằng tài khoản mẫu khác tablet để không đá phiên.
- Hai lỗi trang chủ trong `2026-12-24-test-tablet.md` (trần ngày, vé tháng) và câu hỏi ô tìm đường, thông báo đã xử lý ở task này.
- Migration `0024_concession_since`.

### Còn lại, rủi ro, câu hỏi mở
- Chưa kiểm trên máy: trạng thái ưu đãi đã duyệt, màn tìm đường và xuống xe với nền mới. Chưa đo số khung hình của hiệu ứng.
- Database dev có một hồ sơ HSSV đang chờ duyệt; duyệt nó trên Web Admin thì thấy được trạng thái đã xác nhận.
- Đăng ký người cao tuổi "tại quầy" ([concession-application](../../docs/04-functions/concession-application.md)) chưa thấy code backend gán ưu đãi.
- "tb hoạt động" trong yêu cầu gốc chưa được người dùng nói rõ; thẻ "Hoạt động" đang hiện cả trạng thái, điện thoại và thông báo.

### Môi trường thử (theo yêu cầu người dùng, database dev)
- Tablet: POS đã duyệt (`POS-TS06`); thêm ca tuyến 08 cho `soatve.08` tối 24/12 và cả ngày 25/12; ca cũ mở từ 23/12 đã đóng cưỡng bức, máy `POS-USB-P5B5ZC` vì thế bị thu hồi.
- Mật khẩu `ql.samco1` không khớp `SEED_STAFF_PASSWORD`.
- APK POS cũ thiếu `libexpo-av.so` cho x86_64 (crash trên máy ảo); build lại thì hết.
