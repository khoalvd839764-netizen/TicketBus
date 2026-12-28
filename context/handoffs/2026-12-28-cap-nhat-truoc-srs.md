## Cập nhật cuối trước khi viết SRS
- Ngày: 2026-12-28 · Gói: P02, P03, P10, P11 · Trạng thái: xong code, chưa commit, chờ test tay
- Danh sách và quyết định của người dùng: [lastupbeforesrs](../lastupbeforesrs.md).

### Kết quả
- Web Admin nhớ trình duyệt 30 ngày (migration `0038_trusted_browsers`), quy tắc ở [08-security](../../docs/08-security/README.md).
- Một Admin là đủ cho tạo Admin, trao phạm vi Trung tâm, đổi số cấp quản lý, quy tắc ở [03-rbac](../../docs/03-rbac/README.md). Lệnh khôi phục: `tb.sh reset-admin-phone`.
- Dữ liệu mẫu 30 ngày: `tb.sh load-demo`; đơn vị mẫu đổi thành SaigonBus và Phương Trang (tên đăng nhập, khóa `samco`, `htx` giữ nguyên).
- Database dev: đã nạp dữ liệu mẫu, xóa 5 đơn vị rác do test để lại; sao lưu trước khi xóa `backups/ticketbus-20261228-195254.dump`.

### Quyết định và lý do
- Cookie nhớ trình duyệt chứa tối đa 10 token để nhiều tài khoản dùng chung một máy không đè nhau.
- Admin tự đổi số của mình dùng OTP gửi tới số mới, mượn `purpose = CHANGE_DEVICE` để không phải đổi ràng buộc database.

### Kiểm tra
- Backend 634, database 22, web 46, api-client 80 đạt hết; typecheck, lint đạt.
- Đã chạy thật: đăng nhập nhớ trình duyệt trên máy dev; `reset-admin-phone` trên database tạm; dữ liệu mẫu trên bản sao database dev.

### Còn lại, rủi ro, câu hỏi mở
- Số liệu mẫu gắn với tên doanh nghiệp thật: luận và demo phải ghi là dữ liệu giả định. Phương Trang mới có tuyến 19, 53, chưa đúng thực tế.
- Khung Figma AA19 và PDF màn hình còn theo quy tắc hai Admin, OTP mỗi lần đăng nhập.
