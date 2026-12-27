## Nâng cấp Web Quản lý đơn vị
- Ngày: 2026-12-27 · Gói: P10 (kèm P01, P03, P13) · Trạng thái: xong (chưa commit, chưa chạy migration lên database dev)

### Kết quả
- Làm hết A, B, C, D, E trong [plan-nang-cap-web-quan-ly-don-vi](../plan-nang-cap-web-quan-ly-don-vi.md). Quy tắc lương: [staff-app](../../docs/04-functions/staff-app.md); API: [moc-2-3](../../docs/06-api/moc-2-3.md).

### Quyết định và lý do
- `POST /api/v1/admin/assignments` dùng chung `Be09Service.validate_assignment_constraints` nhưng giữ mã lỗi trùng giờ `SHIFT_CONFLICT` (mặc định của `be09` là `SHIFT_OVERLAP`) để không phá các bài test và client cũ đang bắt `SHIFT_CONFLICT`.
- Cập nhật helper tạo dữ liệu `next_shift` trong `backend/tests/test_be04_fixes.py` truyền thêm `override_reason="Ca ke tiep"` vì bài kiểm BE04 cố ý tạo hai ca liền nhau cách 1 phút để kiểm chuỗi HMAC trên cùng máy, nay chịu ràng buộc nghỉ tối thiểu 10 giờ theo A1 (không đổi bất kỳ assertion nào của BE04).
- Bảng màu riêng của Quản lý đơn vị đặt một khối biến `--dv-*` trong `.tb-app-shell--light` (`web/admin/src/index.css`) kèm fallback về token chung cho các shell khác khi xem chế độ chỉ xem; mở rộng `web/admin/tests/static.test.mjs` cho phép khai báo hex với tiền tố `--dv-*` tương tự `--it-*`, không đụng `packages/tokens`.
- Đơn giá, mốc thưởng nhập nhầm: đặt lại cùng ngày hiệu lực thì bản tạo sau thắng (`pay_rates.created_at` thêm trong `0035`); không sửa bản cũ. Người chuyển đơn vị giữa tháng: mốc thưởng tính riêng từng đơn vị.
- Link từ Tổng quan mở đúng ngày, đúng ca: `/company/dispatch?date=&shift=`.

### Kiểm tra
- Backend 567/567, database 14/14, web 44/44, api-client 68/68, App Nhân viên 21/21; typecheck, lint, build đạt.
- Trình duyệt, bản mock: mọi trang của Quản lý đơn vị ở 1440, 1024, 390 px; mọi mục menu của IT, Admin ở 390 px.

### Còn lại, rủi ro, câu hỏi mở
- Chưa chạy `0035` trên database dev; phải chạy trước khi khởi động lại backend dev. Chưa bấm thử web nối backend thật. App Nhân viên chưa mở trên máy để xem màn lương mới.
- Thưởng mốc chuyến cộng cho mọi chuyến trong tháng: chọn theo đề xuất, người dùng chưa xác nhận.
- Mock: bảng Điều độ và Phân ca tuần dùng hai bộ dữ liệu khác nhau.
- Web Trung tâm ở 390 px còn tràn (`/center/routes`, `/center/timetables`, `/center/fares`); mock `/center/ekyc` lỗi tải. Có từ trước, để đợt Trung tâm.
- Chưa thêm dòng vào `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`: đang có thay đổi khác chưa commit.
