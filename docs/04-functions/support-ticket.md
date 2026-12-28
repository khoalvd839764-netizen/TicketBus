# Yêu cầu hỗ trợ kỹ thuật (`support-ticket`)

Tính năng: F5 (mở rộng) · Gói: P10, P13 · Trạng thái: đã làm (đặc tả 2026-12-22).

Quyết định: [đặc tả 8.22](../00-dac-ta-tong-quan.md). Quyền: [03-rbac](../03-rbac/README.md). Chỉ dành cho lỗi kỹ thuật; khách bị trừ tiền sai đi theo [complaint](complaint.md).

## Đầu vào
- Người gửi: `CREW`, `CASHIER` trên App Nhân viên; Quản lý đơn vị trên Web Admin; IT đơn vị ghi hộ nhân viên (`CREW`, `CASHIER`) trong đơn vị trên Web Admin (bắt buộc chọn nhân viên, không ghi cho chính mình).
- Loại: tài khoản, máy, mạng, khác.
- Mô tả, máy liên quan (điền sẵn máy dùng gần nhất). Người gửi đang có ca mở thì server tự đánh dấu "Trong ca".

## Luồng
1. Gửi → `SupportTickets` `OPEN`. Yêu cầu "Trong ca" xếp trên cùng.
2. IT đơn vị nhận → `IN_PROGRESS`, làm ngay trong yêu cầu: gửi link đặt lại mật khẩu, mở khóa tài khoản, duyệt hoặc thu hồi máy.
   - Chỉ khi yêu cầu `IN_PROGRESS`; quyền của từng thao tác giống hệt ở màn Nhân viên và Thiết bị.
   - Máy liên quan: máy ghi trên yêu cầu, máy người gửi đăng ký hoặc từng đăng nhập, cùng đơn vị. Máy khác làm ở màn Thiết bị.
   - Cần hỏi thêm thì IT nhắn ngay trong yêu cầu; người gửi trả lời trên App Nhân viên hoặc Web Admin. Quản lý đơn vị chỉ nhắn được trong yêu cầu mình gửi (kể cả gửi hộ) hoặc yêu cầu đang chờ quản lý. Trao đổi chỉ thêm, dừng khi yêu cầu đã xong.
   - Đính kèm ảnh (tùy chọn `images_base64`): áp dụng khi tạo yêu cầu (App Nhân viên) hoặc gửi tin nhắn/ghi chú trao đổi (Web Admin, App Nhân viên). Có thể chụp hoặc chọn từ thư viện, tự thu nhỏ cạnh dài 1600 px JPEG trước khi gửi (trên trình duyệt thiếu `createImageBitmap` thì gửi ảnh gốc nếu trong giới hạn). Chỉ nhận JPEG/PNG/WebP kiểm bằng magic bytes, tối đa 5 ảnh/mục và 5 MB/ảnh; ảnh lưu qua `FileStorage` (bảng `record_attachments`), tải qua `GET /api/v1/admin/support-tickets/{id}/attachments/{att_id}` hoặc `GET /api/v1/staff/support-tickets/{id}/attachments/{att_id}` với kiểm quyền đúng người gửi/đơn vị.
3. Xong → `RESOLVED`, bắt buộc ghi cách xử lý; người gửi nhận thông báo và mở lại được trong 24 giờ.

## Quy tắc
- Đổi số điện thoại: IT nhập số mới, trạng thái `WAITING_MANAGER`; Quản lý đơn vị xác nhận rồi mới có hiệu lực ([03-rbac](../03-rbac/README.md)). Không có số mới thì không chuyển Quản lý; yêu cầu không có số đang chờ đổi thì IT vẫn đóng được.
- Đổi số qua yêu cầu theo đúng luồng đổi số ở màn Nhân viên: chỉ cho `CREW`, `CASHIER`, số chưa ai dùng; Quản lý thấy số mới (đã che) trước khi xác nhận. Đang chờ thì IT không chuyển sang trạng thái khác được.
- Quản lý đơn vị chỉ xác nhận đổi số, không xử lý yêu cầu khác. Yêu cầu đã xong chỉ người gửi mở lại được (trong 24 giờ, gồm cả yêu cầu kiểm tra máy do Trung tâm tạo).
- Máy nghi vấn: Quản lý Trung tâm (Vé và khách hàng) kết luận vi phạm ([offline-sync](offline-sync.md)) sẽ tự tạo yêu cầu loại `DEVICE` gửi IT của đơn vị vận tải quản lý máy đó để kiểm tra, nội dung không chứa số lượt khách của ca, tên khách hay số tiền. IT chỉ xử lý thiết bị, không xem số điện thoại hay thao tác trên tài khoản người của Trung tâm. Khi IT xử lý xong, nhãn nghi vấn của máy chỉ được gỡ nếu máy không còn lượt nghi vấn `OPEN` và không còn yêu cầu kiểm tra nào chưa xong.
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
