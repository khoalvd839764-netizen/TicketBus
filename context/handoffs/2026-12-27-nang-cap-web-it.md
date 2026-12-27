## Nâng cấp Web IT đơn vị
- Ngày: 2026-12-27 · Gói: P10 (kèm P03) · Trạng thái: xong, chờ người dùng review (chưa commit)

### Kết quả
- Làm hết A, B, C, D trong [plan-nang-cap-web-it](../plan-nang-cap-web-it.md). Hai điểm chọn theo đề xuất, người dùng chưa trả lời: IT được ghi hộ yêu cầu hỗ trợ; IT không thấy giờ làm tuần.
- Tham số và mã lỗi mới: [moc-1](../../docs/06-api/moc-1.md), [moc-2-3](../../docs/06-api/moc-2-3.md) mục "Tham số thêm cho Web IT".

### Quyết định và lý do
- **Đổi vai trò (`update_user`):** chỉ thu hồi phiên khi bỏ vai trò nhân viên (`CREW`, `CASHIER`), giữ nguyên hành vi cũ khi Admin sửa vai trò cấp quản lý.
- **Lọc `Ưu tiên trong ca` (B1):** lọc phía client trên danh sách đang mở (`during_shift && status !== "RESOLVED"`), giữ nguyên hợp đồng API `listAdminSupportTickets`.
- **Thông báo sau cho nghỉ việc (B3):** dùng bộ nhớ tạm (`features/flash.ts`), đọc khi vẽ và xóa trong effect vì React dev vẽ hai lần; không dùng query URL hay bộ nhớ trình duyệt.
- **Số liệu "Ngoài ca" ở Phiên đang mở (C3):** đếm `!multi_device && !shift_match` để khớp trực tiếp số dòng mang nhãn "Ngoài ca" trong bảng.
- **Sửa kiểm tra tĩnh `web/admin/tests/static.test.mjs`:** nới quy tắc kiểm tra mã hex riêng cho khối khai báo biến `--it-*` một chỗ trong `web/admin/src/index.css` (vì không được sửa `packages/tokens`); mọi mã hex ngoài khai báo `--it-*` vẫn bị chặn.
- Không cập nhật `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md` theo mục "Giới hạn" của kế hoạch (đang có thay đổi riêng chưa commit).

### Kiểm tra
- Web 42/42, api-client 66/66, typecheck, lint đạt. Backend: 557/557 đạt.
- Trình duyệt, bản mock: mọi trang IT ở 1440, 1024, 390 px; khung menu của Admin.

### Còn lại, rủi ro, câu hỏi mở
- Chưa bấm thử web nối backend thật.
- `test_review_part2.py` thỉnh thoảng hỏng vì biển số xe mẫu sinh ngẫu nhiên bị trùng (`backend/tests/test_dot10_be12.py:19`).
- Chưa thêm dòng vào `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`: ba file đang có thay đổi khác chưa commit.
