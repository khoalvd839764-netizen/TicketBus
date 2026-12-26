## Gói nâng cấp theo tác nhân
- Ngày: 2026-12-24 → 25 · Gói: P02, P03, P05, P07, P08, P10, P13 · Trạng thái: chờ review, chưa commit
- Yêu cầu: [plan-nang-cap-tac-nhan](../plan-nang-cap-tac-nhan.md).

### Đã xong
| Đợt | Nội dung | Migration | Quy tắc |
|---|---|---|---|
| 1 | IT1 xử lý ngay trong yêu cầu; IT2 lịch sử đăng nhập | — | [support-ticket](../../docs/04-functions/support-ticket.md), [timetable-dispatch](../../docs/04-functions/timetable-dispatch.md) mục 1 |
| 2 | Đơn giá lương không lùi ngày; đổi số Quản lý, IT, Admin cần hai người (chủ tài khoản Admin được xác nhận đề nghị của Admin khác, người dùng chốt 2026-12-25) | — | [staff-app](../../docs/04-functions/staff-app.md), [03-rbac](../../docs/03-rbac/README.md) |
| 3 | Tách `CENTER` thành `CENTER_OPS`, `CENTER_CARE` | `0026` | [03-rbac](../../docs/03-rbac/README.md) |
| 4 | Phản ánh dịch vụ | `0027` | [service-feedback](../../docs/04-functions/service-feedback.md) |
| 5 | Ghi nhận nộp ngân hàng | `0028`, `0030` | [shift-reconciliation](../../docs/04-functions/shift-reconciliation.md) |
| 6 | IT8 hỏi lại, IT9 tình trạng máy, IT10 nhật ký đơn vị | `0029` | [support-ticket](../../docs/04-functions/support-ticket.md), [device-enrollment](../../docs/04-functions/device-enrollment.md) |
| 7 | Cổng thanh toán, Khách vãng lai | — | đặc tả mục 3 |

### Kiểm tra
- `bash scripts/tb.sh test`: database 13/13, backend 483/483.
- api-client 59/59, web 31/31, POS 98, Nhân viên 18, Hành khách 63, Quầy 18; typecheck, lint, build web đạt.
- Migration `0026`–`0030` đã thử nâng, hạ, nâng trên database tạm.
- Bấm thử web ở bản giả lập mới xem: yêu cầu hỗ trợ (IT), nộp ngân hàng, menu Trung tâm. **Chưa** bấm thử các màn mới còn lại, chưa chạy app trên máy, chưa thử với server thật.

### Lưu ý
- Bản demo đang chạy chưa có thay đổi; khởi động lại phải chạy migration `0026`–`0030`.
- Hạ `0026`: người chỉ giữ một phạm vi nhận lại toàn quyền Trung tâm (mô hình cũ không có một nửa).
- Pin máy luôn trống: cần thêm `expo-battery` (tải thư viện, dựng lại APK). Đầu đọc cửa ra chưa báo tình trạng, không cảnh báo mất liên lạc.
- App Nhân viên: nút "Bổ sung thông tin" nay là trả lời trong trao đổi, không còn nối chữ vào mô tả.
- Kèm sửa: bản giả lập trả 403 cho báo động SOS ở Web Admin.
- `BankDepositService` dùng lại `_decode_document` (hàm riêng của `be13_service`); nên chuyển sang `core/storage`.
- Khung Figma cần sửa (chưa sửa): menu và thẻ phiên Quản lý Trung tâm theo phạm vi; chọn vai trò ở tài khoản Admin; chưa có khung cho đổi số tài khoản quản lý, lịch sử đăng nhập, phản ánh (web, app), nộp ngân hàng, trao đổi yêu cầu (web, app), tình trạng máy, nhật ký đơn vị.

### Câu hỏi mở (đang chọn phương án an toàn)
- Thêm phạm vi thứ hai: tài khoản về chờ xác nhận nên tạm mất cả phạm vi đang có.
- "Người giữ hợp đồng không kết luận nghi vấn" mới chặn theo phạm vi; người giữ cả hai vẫn kết luận được.
- Bỏ quyền Trung tâm xem yêu cầu hỗ trợ kỹ thuật (ma trận để trống, web không có màn).
- Phản ánh: tự đặt hạn 30 ngày, 5 lần/24 giờ, trả lời một lần.
- Nộp ngân hàng: không có bước xác nhận (chỉ hủy phiếu cần người thứ hai, người dùng giao tự chọn 2026-12-25); Trung tâm không xem được.
- Lịch sử đăng nhập: Quản lý đơn vị cũng xem (chỉ đọc).
- Nhật ký đơn vị không cho Quản lý đơn vị xem.
- AF2 có nút "Chuyển cho Quản lý đơn vị", không thuộc IT1, chưa làm.
