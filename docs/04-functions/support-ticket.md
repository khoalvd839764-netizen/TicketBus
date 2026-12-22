# Yêu cầu hỗ trợ kỹ thuật (`support-ticket`)

Tính năng: F5 (mở rộng) · Gói: P10, P13 · Trạng thái: đặc tả đã viết (2026-12-22).

Quyết định: [đặc tả 8.22](../00-dac-ta-tong-quan.md). Quyền: [03-rbac](../03-rbac/README.md). Chỉ dành cho lỗi kỹ thuật; khách bị trừ tiền sai đi theo [complaint](complaint.md).

## Đầu vào
- Người gửi: `CREW`, `CASHIER` trên App Nhân viên; Quản lý đơn vị trên Web Admin.
- Loại: tài khoản, máy, mạng, khác.
- Mô tả, máy liên quan (điền sẵn máy dùng gần nhất). Người gửi đang có ca mở thì server tự đánh dấu "Trong ca".

## Luồng
1. Gửi → `SupportTickets` `OPEN`. Yêu cầu "Trong ca" xếp trên cùng.
2. IT đơn vị nhận → `IN_PROGRESS`, làm ngay trong yêu cầu: gửi link đặt lại mật khẩu, mở khóa tài khoản, duyệt hoặc thu hồi máy.
3. Xong → `RESOLVED`, bắt buộc ghi cách xử lý; người gửi nhận thông báo và mở lại được trong 24 giờ.

## Quy tắc
- Đổi số điện thoại: IT nhập số mới, trạng thái `WAITING_MANAGER`; Quản lý đơn vị xác nhận rồi mới có hiệu lực ([03-rbac](../03-rbac/README.md)).
- Máy nghi vấn không xử lý ở đây, thuộc Quản lý Trung tâm ([offline-sync](offline-sync.md)).
- Mọi thao tác từ yêu cầu ghi `AuditLogs` kèm mã yêu cầu.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Quên mật khẩu nên không vào được app để gửi | Tự lấy lại bằng OTP ở màn đăng nhập; không nhận được OTP hoặc đã đổi số thì nhờ Quản lý đơn vị gửi hộ |
| Mất máy, hoặc có máy chờ duyệt lúc không có IT trực | Quản lý đơn vị thu hồi hoặc duyệt khẩn cấp ([device-enrollment](device-enrollment.md)) |
| Gửi nhầm chuyện tiền hoặc ca | IT chuyển cho Quản lý đơn vị |

## Tiêu chí nghiệm thu (đặc tả)
- IT đơn vị A không thấy yêu cầu, nhân viên, máy của đơn vị B.
- Token `IT` gọi API phân ca, đối soát, lương bị từ chối.
