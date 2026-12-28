# Khiếu nại trừ tiền sai (`complaint`)

Tính năng: F5 (mở rộng) · Gói: P07, P10 · Trạng thái: đặc tả đã viết (2026-12-20).

Quy tắc chính: [đặc tả 8.11](../00-dac-ta-tong-quan.md).

## Luồng
1. Khách chọn một hoặc nhiều lượt cùng lý do trong lịch sử (App Hành khách) hoặc nhờ quầy gửi hộ (thu ngân tra cứu với lý do khiếu nại, [03-rbac](../03-rbac/README.md)); chỉ lượt trong 30 ngày.
2. Chọn lý do: trừ hai lần, sai giá (ưu đãi/chuyển tuyến/trần không được áp), đã xác nhận xuống nhưng không được hoàn (tuyến theo số trạm), không đi chuyến này, khác; thêm mô tả và ảnh minh chứng (chụp hoặc chọn từ thư viện, tự thu nhỏ cạnh dài 1600 px JPEG trước khi gửi; tùy chọn `images_base64`, tối đa 5 ảnh JPEG/PNG/WebP, kiểm magic bytes, tối đa 5 MB/ảnh). Không có lý do "quên xác nhận xuống" vì quên thì không được hoàn ([đặc tả mục 5](../00-dac-ta-tong-quan.md)).
   - Ảnh minh chứng chỉ chủ khiếu nại (`GET /api/v1/passenger/complaints/{id}/attachments/{att_id}`), `MANAGER:CENTER_CARE` và `ADMIN` (`GET /api/v1/admin/complaints/{id}/attachments/{att_id}`) xem được; `MANAGER:CENTER_OPS` không có quyền.
3. Server tạo `Complaints` (`OPEN`), gắn các lượt qua `ComplaintScans`; mỗi lượt chỉ một khiếu nại đang mở.
4. Quản lý Trung tâm (Vé và khách hàng) xem lý do khách chọn, lượt gốc kèm trạm lên/xuống và luật giá đã áp, các lượt cùng ngày dạng bảng, sự kiện POS tiếng Việt và kết quả tính lại chỉ đọc từ server (không ghi sổ, không kích hoạt vé kỳ; không tính được thì nêu rõ, không đoán số; chênh lệch chỉ là gợi ý, không điền sẵn số tiền hoàn) → `ACCEPTED` (nhập số tiền hoàn, xác nhận lại trước khi gửi) hoặc `REJECTED` (ghi lý do).
   - Khi cần xác minh bảng giá, trạm hoặc lịch chạy trên tuyến: chuyển yêu cầu sang Quản lý Trung tâm (Khai thác) (`POST /admin/complaints/{id}/referrals`, mỗi khiếu nại tối đa một yêu cầu `OPEN` cùng lúc; ghi chú chặn dãy từ 9 chữ số trở lên để không lộ dữ liệu cá nhân). Khai thác chỉ thấy số khiếu nại, tuyến, loại và ghi chú (không thấy khách, lượt hay số tiền), trả lời một lần (`POST /admin/ops-referrals/{id}/answer`); khiếu nại vẫn thuộc Vé và khách hàng và không đổi hạn trả lời.
5. `ACCEPTED`: vượt ngưỡng thì chờ Admin duyệt trước, trạng thái `WAITING_ADMIN` ([change-approval](change-approval.md)); nếu Admin duyệt thì ghi bút toán hoàn tiền khiếu nại vào sổ cái, lượt gốc không sửa; nếu Admin từ chối thì khiếu nại quay về `OPEN` (`refund_amount` về trống), không báo khách và không gửi lý do của Admin cho khách, để Vé và khách hàng sửa số tiền gửi lại yêu cầu mới hoặc tự từ chối.
6. Thông báo kết quả cho khách trong app.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Lượt quá 30 ngày | Không cho gửi |
| Lượt đang chờ đồng bộ tính lại | Cho gửi; Quản lý Trung tâm (Vé và khách hàng) xử lý sau khi server tính lại xong |
| Số tiền hoàn lớn hơn tổng đã trừ của các lượt | Không cho nhập |

## Tiêu chí nghiệm thu (đặc tả)
- Mọi khoản hoàn có bút toán riêng trỏ về khiếu nại và người duyệt (audit).
