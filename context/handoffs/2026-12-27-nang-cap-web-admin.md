## Nâng cấp Web Admin cho vai trò Admin
- Ngày: 2026-12-27 · Gói: P10 (kèm P06) · Trạng thái: xong, chờ người dùng review; ở nhánh `nang-cap-web-admin`, chưa push

### Kết quả
- Làm hết [plan-tong-quan-admin](../plan-tong-quan-admin.md): Chờ duyệt (C1–C6), Tổng quan, Báo cáo (R1–R5), SOS, Nhật ký (K1–K3).
- Ngoài plan: tab "Hồ sơ & Điều kiện" của đơn vị vận tải hiện đủ hồ sơ, 4 điều kiện, hợp đồng; chi tiết nhật ký hiện bảng Trước/Sau tiếng Việt thay cho JSON; độ đông sửa theo docs (75% là Vừa, ghế dự phòng 50).
- Sửa thêm lỗi có sẵn ở báo cáo Đúng lịch: chuyến đã gắn lịch này bị ghép nhầm sang lịch khác gần giờ hơn.

### Quyết định và lý do
- So sánh doanh thu chỉ dùng phần thu qua ví, cùng giờ: tiền mặt chỉ được cộng sau khi nhận tiền ca. Chi tiết ở [moc-1](../../docs/06-api/moc-1.md).
- Nhật ký chỉ lưu một phía thì hiện "Không ghi", không để trống, tránh hiểu nhầm là giá trị đã bị xóa. Trường, hành động mới thì thêm nhãn ở `auditDiff.ts`, `auditLabels.ts`; thiếu nhãn thì hiện nguyên mã.

### Kiểm tra
- Backend 549 bài đạt (chạy chia nhóm trên nhiều database, chưa chạy liền một lượt bằng `tb.sh test`); web 39, api-client 66, typecheck, lint, build qua.
- Trình duyệt: chỉ chạy bản mock (1440, 1024, 390 px). Dữ liệu dev thật mới gọi thẳng phần xử lý, chưa bấm trên web nối backend.

### Còn lại, rủi ro, câu hỏi mở
- Bấm thử với backend thật, nhất là duyệt các loại yêu cầu `COMPANY`.
- Trang Tài khoản quản lý, tab Điều độ và Xe trong Đơn vị vận tải còn tràn ngang ở 390 px.
- `test_dot7_be08.py`, `test_be01_seed_routes.py` hỏng nếu đổi thứ tự file test (lỗi ở bước nạp `seed_m1.py`); thứ tự mặc định thì đạt.
- Chưa chốt: cho tải lên, xem bản chụp hợp đồng khi duyệt đơn vị vận tải (`company_contracts.document_url` có sẵn, form chưa có ô).
