# Đồng bộ POS – server (`offline-sync`)

Tính năng: F1, F2, F5 · Gói: P05, P08 · Trạng thái: đặc tả đã viết (2026-12-20).

Nguyên tắc đồng bộ (dữ liệu xuống, sự kiện lên, chuỗi băm, lệch giờ): [online-offline.md – Đồng bộ](../00-architecture/online-offline.md). File này mô tả luồng và xử lý lỗi.

## Đồng bộ xuống (server → POS)
- **Khi mở ca:** tải đủ dữ liệu tham chiếu (danh sách ở [online-offline.md – Đồng bộ](../00-architecture/online-offline.md)). Ghi độ lệch giờ POS so với server.
- **Trong ca, có mạng:** hỏi phần thay đổi theo số phiên bản của từng loại dữ liệu; blacklist hỏi trước tiên.
- Mở ca cần mạng vì phải lấy phân công ([đặc tả 8.13](../00-dac-ta-tong-quan.md)); mất mạng sau khi mở ca thì chạy offline như cũ.
- **Đầu đọc cửa ra:** có mạng ở bãi thì tải lịch phân công của xe trong ngày và danh sách trạm; không cần mở ca.

## Đồng bộ lên (POS → server)
1. Có mạng (cầu dao đóng hoặc health check thành công) → POS gửi ngay từng sự kiện trong hàng đợi theo số thứ tự tăng dần; không chờ mạng ổn định.
2. Mỗi sự kiện gồm: UUIDv7, số thứ tự máy, timestamp POS + độ lệch giờ, HMAC sự kiện trước, nội dung lượt (loại, dữ liệu đọc được, kết quả POS đã hiện).
3. Server trả `ack` theo UUIDv7; POS xóa sự kiện khỏi hàng đợi khi nhận `ack` (bản ghi vẫn giữ trong SQLite đến kết ca).
4. Gửi lại cùng UUIDv7 → server trả lại kết quả cũ, không tạo giao dịch mới.

## Server xử lý một sự kiện
1. Kiểm chứng chỉ thiết bị POS và chuỗi băm: HMAC khớp sự kiện trước, số thứ tự liền mạch. Khi có mạng lại, lượt online mới có thể tới trước hàng đợi cũ, nên thiếu số chỉ là "đang chờ"; tới lúc kết ca (đầu đọc: sau 24 giờ có mạng) vẫn thiếu mới tính là đứt chuỗi.
2. Chỉnh timestamp theo độ lệch giờ đã ghi khi mở ca.
3. Tính đủ 6 bước giá ([fare-calculation](fare-calculation.md)) như lượt online, với lịch sử đầy đủ của khách.
4. Ghi sổ cái (`WalletTransactions`), không sửa bản ghi gốc:
   - Đủ tiền → bút toán trừ lượt.
   - Thiếu tiền → trừ phần có, phần còn lại ghi nợ, đưa vào blacklist lý do nợ ([đặc tả 8.12](../00-dac-ta-tong-quan.md)).
   - Mã thẻ chưa đăng ký hoặc QR của tài khoản đã xóa → không trừ được ai, ghi thất thu. Thẻ khóa trước lượt đi cũng ghi thất thu; khóa sau lượt đi, hoặc tài khoản chỉ bị khóa, thì vẫn tính cho khách.
5. Phát hiện gian lận:
   - Cùng thẻ NFC quẹt trên hai xe quá gần nhau về thời gian (nghi sao chép) → vẫn tính tiền; chỉ tự động khóa thẻ và đẩy blacklist khi khoảng cách GPS giữa hai lượt không thể đi kịp (ngưỡng cấu hình), còn lại chỉ đánh dấu nghi vấn (`ReviewFlags`) để Quản lý Trung tâm (Vé và khách hàng) xem xét.
   - Cùng QR (cùng timestamp) dùng trên hai xe → tính cả hai lượt cho chủ tài khoản, đánh dấu nghi vấn.
6. Tạo thông báo trong app cho khách nếu có ghi nợ hoặc khóa thẻ ([đặc tả mục 4](../00-dac-ta-tong-quan.md)).

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Thiếu số thứ tự (log bị xóa bớt) hoặc HMAC không khớp | Vẫn nhận các sự kiện hợp lệ; đánh dấu máy POS "nghi vấn", báo Quản lý Trung tâm (Vé và khách hàng); ca không được đối soát tự động. Kết luận vi phạm tạo yêu cầu kiểm tra máy gửi IT đơn vị trong cùng giao dịch; nhãn nghi vấn của máy chỉ gỡ khi bỏ qua hoặc IT xử lý xong yêu cầu mà máy không còn lượt nghi vấn `OPEN` hay yêu cầu kiểm tra nào chưa xong |
| Chứng chỉ thiết bị POS đã thu hồi (máy mất) | Từ chối sự kiện mới; sự kiện ghi trước thời điểm thu hồi vẫn xử lý; máy chỉ được gọi API gửi hàng đợi, không gọi được API nào khác |
| Mất mạng giữa lúc gửi | Sự kiện chưa có `ack` gửi lại ở lần sau với cùng UUIDv7 |
| Hàng đợi chưa đồng bộ quá 4 giờ | POS cảnh báo tiếp viên |
| Kết ca khi còn hàng đợi | Không cho kết ca; POS báo "Còn N lượt chưa đồng bộ" đến khi gửi hết (bến nên có Wi-Fi) |
| Máy POS hỏng trước khi đồng bộ | Mất các lượt chưa gửi; chấp nhận rủi ro, ghi báo cáo thất thu theo phiếu kết ca nếu có |

## Tiêu chí nghiệm thu
- Tắt mạng, quét nhiều lượt, bật mạng: mọi lượt lên server, số dư và sổ cái đúng, không trùng.
- Gửi lại toàn bộ hàng đợi hai lần: không có giao dịch trùng.
- Xóa một sự kiện giữa hàng đợi trong SQLite: server phát hiện và đánh dấu máy nghi vấn.
- Tài khoản 0đ đi 2 lượt khi POS offline, bật mạng: tài khoản bị ghi nợ đúng 2 lượt và vào blacklist.
