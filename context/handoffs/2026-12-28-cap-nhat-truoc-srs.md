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

## Rà soát web lần cuối
- Ngày: 2026-12-28 · Gói: P05, P10 · Trạng thái: xong, chưa commit. Danh sách đã làm: [lastupbeforesrs mục 5](../lastupbeforesrs.md).
- Quản lý đơn vị nhắn được trong yêu cầu hỗ trợ đang chờ quản lý (trường `can_message`).
- Ngưỡng phân ca mới (migration `0039`): quy tắc ở [timetable-dispatch](../../docs/04-functions/timetable-dispatch.md). Căn cứ luật lấy từ trang tra cứu và báo, chưa đối chiếu văn bản gốc.
- Danh sách CCCD chỉ trả 100 hồ sơ, kèm `total` để giao diện báo còn thiếu.
- Máy dev: đã chạy `0039`, sửa tay vài dòng dữ liệu mẫu sai quy tắc (người soạn, giờ nghỉ của ca từ 29/12); ca đã qua giữ nguyên.
- Kiểm: backend 639, database 23, web 49, api-client 82 đạt; chụp lại 15 trang ở 1440 và 390 px, không tràn ngang.
