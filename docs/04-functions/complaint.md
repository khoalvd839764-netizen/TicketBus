# Khiếu nại trừ tiền sai (`complaint`)

Tính năng: F5 (mở rộng) · Gói: P07, P10 · Trạng thái: đặc tả đã viết (2026-12-20).

Quy tắc chính: [đặc tả 8.11](../00-dac-ta-tong-quan.md).

## Luồng
1. Khách chọn một hoặc nhiều lượt cùng lý do trong lịch sử (App Hành khách) hoặc nhờ quầy gửi hộ (thu ngân tra cứu với lý do khiếu nại, [03-rbac](../03-rbac/README.md)); chỉ lượt trong 30 ngày.
2. Chọn lý do: trừ hai lần, sai giá (ưu đãi/chuyển tuyến/trần không được áp), đã xác nhận xuống nhưng không được hoàn (tuyến theo số trạm), không đi chuyến này, khác; thêm mô tả. Không có lý do "quên xác nhận xuống" vì quên thì không được hoàn ([đặc tả mục 5](../00-dac-ta-tong-quan.md)).
3. Server tạo `Complaints` (`OPEN`), gắn các lượt qua `ComplaintScans`; mỗi lượt chỉ một khiếu nại đang mở.
4. Quản lý Trung tâm (Vé và khách hàng) xem lượt gốc, các lượt cùng ngày, sự kiện POS, kết quả tính lại → `ACCEPTED` (nhập số tiền hoàn) hoặc `REJECTED` (ghi lý do).
5. `ACCEPTED`: vượt ngưỡng thì chờ Admin duyệt trước, trạng thái `WAITING_ADMIN` ([change-approval](change-approval.md)); sau đó ghi bút toán hoàn tiền khiếu nại vào sổ cái; lượt gốc không sửa.
6. Thông báo kết quả cho khách trong app.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Lượt quá 30 ngày | Không cho gửi |
| Lượt đang chờ đồng bộ tính lại | Cho gửi; Quản lý Trung tâm (Vé và khách hàng) xử lý sau khi server tính lại xong |
| Số tiền hoàn lớn hơn tổng đã trừ của các lượt | Không cho nhập |

## Tiêu chí nghiệm thu (đặc tả)
- Mọi khoản hoàn có bút toán riêng trỏ về khiếu nại và người duyệt (audit).
