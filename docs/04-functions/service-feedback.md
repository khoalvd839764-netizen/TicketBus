# Phản ánh dịch vụ (`service-feedback`)

Tính năng: F5 (mở rộng) · Gói: P07, P10 · Trạng thái: đã code (2026-12-24). Quyền: [03-rbac](../03-rbac/README.md). Tách khỏi khiếu nại trừ tiền ([complaint](complaint.md)): không đụng tới lượt đi, ví, sổ cái.

## Đầu vào
- Khách đã đăng nhập, trên App Hành khách.
- Loại: thái độ phục vụ, bỏ trạm, để quên đồ, khác.
- Tuyến, ngày giờ xảy ra, mô tả; biển số nếu nhớ.

## Luồng
1. Khách gửi → `OPEN`. Server gán đơn vị khai thác tuyến **vào ngày xảy ra** (theo hợp đồng); tuyến đổi đơn vị sau đó thì phản ánh vẫn thuộc đơn vị cũ.
2. Quản lý đơn vị đó trả lời → `ANSWERED`; khách nhận thông báo và xem câu trả lời.
3. Trung tâm phạm vi Vé và khách hàng theo dõi mọi đơn vị, chỉ xem.
4. Trung tâm phạm vi Khai thác chỉ xem số liệu tổng hợp (số phản ánh theo loại, số chưa trả lời) theo đơn vị, tuyến qua báo cáo chất lượng phục vụ (`reports/service-quality`), không thấy mã, nội dung hay thông tin người gửi.

## Quy tắc
- Đơn vị khác không thấy (404).
- Web Admin chỉ thấy tên rút gọn và số đã che.
- Mỗi phản ánh trả lời một lần, không sửa, không xóa; không tự trả lời phản ánh của mình; trả lời ghi `AuditLogs`.
- Chỉ nhận việc xảy ra trong 30 ngày; mỗi khách tối đa 5 phản ánh trong 24 giờ.
- API `admin/feedback` vẫn trả 403 với phạm vi Khai thác.

## Tiêu chí nghiệm thu
- Quản lý đơn vị khác mở hoặc trả lời nhận 404; IT, phạm vi Khai thác nhận 403.
