# FE10 · Web Admin: điều độ, nghỉ, lương, hỗ trợ, đơn vị vận tải và xe

Thuộc: P10 · Cần trước: FE07, FE09 · Quy tắc chung: [README](README.md)

- **Đối chiếu:** ảnh và số đo từng khung ở [figma](../../docs/07-ui-ux/figma/README.md), nhóm FE10 (37 khung).
- Quản lý đơn vị: AD1 (điều độ) · AD9 (chia ca) · ràng buộc ở AD2 · AD3 (đơn nghỉ) · AD4 phần đơn giá, AD10 (lương) · AE5, AE9 (yêu cầu hỗ trợ) · AD13–AD16 (xe, phù hiệu).
- IT đơn vị: AF1, AF2, AF7 (xử lý yêu cầu hỗ trợ).
- Báo cáo đúng lịch (AA11, AC11, AE10) và báo cáo mất mạng (AA14, AC14, AE13), dùng lại component báo cáo của [FE07](FE07-web-admin-doi-soat-bao-cao-loi.md).
- Đơn vị vận tải (Quản lý Trung tâm & Admin): AB21–AB25 (danh sách, lập hồ sơ, chi tiết, tạm ngừng) · AA20 (Admin duyệt hồ sơ) · AB6–AB9, AB13–AB20 (bộ màn chỉ xem theo đơn vị, dùng lại màn của FE06, FE07 và gói này).
- Quy tắc: [timetable-dispatch](../../docs/04-functions/timetable-dispatch.md), [staff-app](../../docs/04-functions/staff-app.md), [support-ticket](../../docs/04-functions/support-ticket.md), [company-onboarding](../../docs/04-functions/company-onboarding.md).
- Xong khi: sinh ca từ lịch → gán người → báo vắng → chọn người thay hợp lệ, gán trùng giờ không lưu được; lập hồ sơ đơn vị → duyệt → tạo tài khoản → thêm xe → đơn vị tự chuyển hoạt động, thiếu điều kiện nào màn chi tiết chỉ đúng điều kiện đó.
