## Tách web Quản lý Khai thác và Quản lý Vé và khách hàng
- Ngày: 2026-12-27 · Gói: P10, P01, P03, P05 · Trạng thái: xong

### Kết quả
- Hoàn thành toàn bộ phần còn lại của [plan-tach-quan-ly-trung-tam.md](../plan-tach-quan-ly-trung-tam.md) sau bước 1:
  - **D:** Migration `0036_center_split_ops_referrals.py` (bảng `ops_referrals` tối đa 1 dòng `OPEN`/khiếu nại, không cấp `DELETE` cho `tb_app`, cấp `SELECT` cho `tb_report`; cột `support_tickets.review_flag_id` và `review_flags.company_seen_*`), cập nhật ERD, `build_tu_dien.py` và `tu-dien-du-lieu.md`.
  - **B1, B2:** Kết luận nghi vấn và bước tiếp theo (tạo yêu cầu kiểm tra máy cho IT không chứa số lượt/tên/tiền, xử lý thẻ, gửi thông báo, gỡ `devices.suspicious` chỉ khi hết cờ `OPEN` và hết yêu cầu kiểm tra chưa xong) nằm trong một giao dịch có khóa `FOR UPDATE`; chặn tự kết luận lượt của mình (`403 SELF_ACTION_FORBIDDEN`); rà toàn bộ `support_service` với yêu cầu do Trung tâm mở (ẩn thông tin người gửi khỏi IT, chặn thao tác tài khoản người Trung tâm, mở lại trong 24h); ca vi phạm hiện ở `company-attention` tới khi bấm "Đã xem"; Admin từ chối khoản hoàn đưa khiếu nại về `OPEN`, giữ `is_open`, không báo khách, không ghi lý do Admin vào `complaints.reply`, hiện ở `center-attention` mục "Admin trả lại".
  - **B3, B4, B5:** Tính lại giá chỉ đọc (`activate_pass=False`, không đổi sổ cái/vé/ví, thiếu căn cứ thì báo rõ); tra cứu khách 2 bước bắt buộc lý do (`REASON_REQUIRED`), chặn tự mở chính mình, lịch sử đi lại chỉ mở với `COMPLAINT`/`REVIEW_FLAG`; chuyển Khai thác xác minh giá/trạm/lịch (`ops_referrals`, cấm chuỗi >=9 chữ số, phía Khai thác không nhận dữ liệu cá nhân/lượt/tiền, trả lời một lần).
  - **C1–C5:** Tải và xem ảnh giấy phép đơn vị bằng `FileStorage` kiểm magic bytes và chủ sở hữu tệp; bỏ hết giá trị giả BE/FE; vòng đời Mở lại, Hợp đồng mới, Chấm dứt (báo đủ điều kiện vướng một lần), Tạm ngừng (hỏi lại kèm số tuyến/ca); lịch chạy bắt `valid_from > hôm nay` (`422 EFFECTIVE_DATE_INVALID`), khóa `pg_advisory_xact_lock` chống trùng đồng thời (`409 TIMETABLE_EXISTS`), xem trước + xem từng chuyến + báo ngày đã sinh ca cũ; server và web cùng kiểm bậc giá theo trạm (bắt đầu từ 1, nối tiếp không hở/chồng, bậc cuối mở) và khung giờ giảm giá (không chồng), so sánh cũ/mới, chặn gửi khi không đổi, hỏi lại trước khi gửi; trang `/center/requests` và tab `Ngưỡng phân ca`.
  - **E1–E6, F, G:** Tách tên vai trò, menu, trang chủ `CenterDashboard` (tối đa 8 việc, đơn phạm vi không gọi API phạm vi kia), trang chi tiết đơn vị 8 tab `/center/companies/:id`, giữ URL cũ `/center/staff` và `/center/devices`; bảng màu tím mận `.tb-app-shell--care` (`--vk-*`) áp cả hộp thoại, tìm nhanh, màn xác nhận phiên; bỏ mã `(AB...)`/`(BE09)`, ngày `dd/mm/yyyy`, responsive 390px không tràn ngang; bổ sung mock concessions/ekyc và đủ dữ liệu mẫu; cập nhật đồng bộ toàn bộ tài liệu ở `docs/03-rbac`, `docs/04-functions`, `docs/06-api`, `docs/07-ui-ux`.

### Quyết định và lý do
- Dùng `pg_advisory_xact_lock(hashtext(...))` trong `create_timetable` thay vì ràng buộc `UNIQUE` trên bảng `timetables` để tránh vỡ dữ liệu cũ đã có (theo yêu cầu plan C3).
- Tách hai trường hợp trong `SupportTicketService.run_action`: yêu cầu gắn `review_flag_id` hoặc người gửi ngoài đơn vị trả `403 IT_ROLE_LIMIT` (chặn IT thao tác trên tài khoản người Trung tâm); yêu cầu cùng đơn vị có người gửi là Quản lý đơn vị để `AdminExtraService`/`IdentityService` trả `404 NOT_FOUND` (giữ nguyên chống dò tài khoản nội bộ theo `test_it_support_actions.py`).
- Bổ sung tham số truy vấn tùy chọn `company_id` cho phạm vi toàn hệ thống trên `GET /api/v1/admin/users` và `GET /api/v1/admin/devices` để tab Nhân viên và Thiết bị trong `/center/companies/:id` lọc đúng theo đơn vị ở cả backend thật và mock (vai trò đơn vị vẫn cố định theo `scope.company_id`).
- Giữ mã lỗi `422 VALIDATION_ERROR` cho kiểm bậc trạm và khung giờ ở `be08_targets.py` để khớp hợp đồng sẵn có (`test_dot7_fixes.py`).

### Kiểm tra
- Backend 587/587, database 15/15, web 45/45, api-client 70/70, App Nhân viên 21/21; typecheck, lint, build đạt.
- Trình duyệt, bản mock: mọi trang của `ql.khaithac`, `ql.khachhang` ở 1440 và 390 px, `ql.trungtam` ở 1440 px không tràn, không nút nào bị cắt; gõ thẳng URL của phạm vi kia ra "Không có quyền truy cập". Trang của Admin, Quản lý đơn vị ở 1440 px vẫn như cũ.

### Còn lại, rủi ro, câu hỏi mở
- Chưa chạy migration `0035`, `0036` lên database dev; phải chạy trước khi khởi động lại backend dev. Chưa bấm thử web nối backend thật.
- Chưa làm: thêm tuyến, sửa trạm trên bản đồ ([kế hoạch](../plan-sua-tuyen-tren-ban-do.md)), nhập và xuất GTFS.
- Ghi chú gửi Khai thác chỉ chặn dãy số dài; tên khách gõ tay thì hệ thống không nhận ra, chỉ có lời nhắc.
- Chưa thêm dòng vào `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`: đang có thay đổi khác chưa commit.
