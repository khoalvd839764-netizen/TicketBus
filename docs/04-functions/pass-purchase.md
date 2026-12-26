# Mua và hủy vé kỳ (`pass-purchase`)

Tính năng: F8 · Gói: P04, P07 · Trạng thái: đặc tả đã viết (2026-12-22).

Nguồn chuẩn: [đặc tả mục 5](../00-dac-ta-tong-quan.md), [fare-calculation](fare-calculation.md), [05-database](../05-database/README.md).

## Đầu vào
- **Mua vé:** `user_id` (từ phiên `PASSENGER`), loại vé (`DAY`, `WEEK`, `MONTH_ROUTE`, `MONTH_ALL`), `fare_group_id` (bắt buộc với `MONTH_ROUTE`, tùy chọn với loại khác), danh sách `route_id` (nếu là vé 1 tuyến), `idempotency_key`.
- **Hủy vé:** `user_id`, `pass_id`.

## Đầu ra
- **Mua vé:** dòng `Passes` (`purchased_at`, `activated_at = null`, `activate_before = purchased_at + PASS_ACTIVATE_DAYS`, mặc định 30 ngày từ cấu hình, `price` là số đã trừ, tính từ `PassPrices` đang hiệu lực và ưu đãi HSSV), dòng `PassRoutes` (nếu có), bút toán `PASS_PURCHASE` (âm) trong `WalletTransactions`.
- **Hủy vé:** cập nhật `Passes.cancelled_at = now()`, bút toán `PASS_REFUND` (dương, 100% giá đã mua) trong `WalletTransactions`.

## Luồng chính
### 1. Mua vé kỳ
1. Server đọc giá hiện hành từ `PassPrices` và `PASS_ACTIVATE_DAYS` từ `FarePolicies` (không tin giá từ client). HSSV còn hạn ưu đãi vào ngày mua được giảm `STUDENT_PERCENT` (như vé lượt, mặc định 50%), làm tròn xuống 1.000đ (chốt 2026-12-26).
2. Kiểm tra phạm vi hợp lệ (`MONTH_ROUTE` phải có `fare_group_id` và tuyến thuộc nhóm).
3. Trong một giao dịch database: kiểm tra `idempotency_key`, tính số dư ví từ tổng `WalletTransactions`, xác nhận đủ tiền và tài khoản không nợ.
4. Trừ tiền bằng bút toán `PASS_PURCHASE` (giá trị âm) và tạo bản ghi `Passes` (`activated_at = null`).
5. Trả thông tin vé gồm `activate_before` và phạm vi tuyến.

### 2. Kích hoạt vé khi đi xe
1. Vé chưa dùng cho tới lượt quét hợp lệ đầu tiên trên tuyến thuộc phạm vi vé.
2. Ở lượt đầu (online hoặc offline đồng bộ về trước `activate_before`), server đặt `activated_at = scanned_at` và tính `valid_until` theo loại vé (ngày/tuần/tháng).
3. Lượt này áp bước 2 của [fare-calculation](fare-calculation.md) → `0đ` (`fare_rule_applied = PASS`).
4. Lượt sớm hơn đồng bộ về muộn: `activated_at` lùi về giờ lượt đó, `valid_until` tính lại. Lượt đã báo 0đ mà nay nằm ngoài hạn thì **giữ 0đ**, không thu thêm và không tự dùng vé khác của khách (chốt 2026-12-23).

### 3. Hủy vé chưa kích hoạt
1. Khách gửi yêu cầu hủy vé trên App Hành khách.
2. Trong một giao dịch database: khóa dòng `Passes`, kiểm tra vé thuộc `user_id`, `activated_at IS NULL`, `cancelled_at IS NULL`, và chưa quá `activate_before`.
3. Kiểm tra chưa có bút toán `PASS_REFUND` cho `pass_id`.
4. Đặt `cancelled_at = now()` và ghi bút toán `PASS_REFUND` bằng đúng `Passes.price` vào `WalletTransactions`.
5. **Quy tắc lượt offline về sau:** nếu khách có lượt offline thực hiện **trước** lúc `cancelled_at` nhưng đồng bộ lên server **sau** khi vé đã hủy, server không kích hoạt lại vé; lượt đó được tính như vé lượt bình thường (áp bước 3–6 của [fare-calculation](fare-calculation.md)).

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Số dư ví không đủ hoặc tài khoản đang nợ | Từ chối `400` (`INSUFFICIENT_BALANCE` / `ACCOUNT_HAS_DEBT`), không tạo vé |
| `MONTH_ROUTE` thiếu nhóm giá hoặc tuyến | Từ chối `400` |
| Gửi lặp cùng `idempotency_key` | Trả kết quả cũ, không trừ tiền hai lần |
| Hủy vé đã kích hoạt (`activated_at IS NOT NULL`) | Từ chối, không hoàn tiền |
| Hủy vé đã quá `activate_before` hoặc đã hủy trước đó | Từ chối, không hoàn tiền |
| Hủy vé của người khác | Trả `404` |

## Tiêu chí nghiệm thu
- Giá vé và số ngày chờ kích hoạt luôn lấy từ `PassPrices` và `FarePolicies` tại server.
- Hủy vé chưa kích hoạt hoàn đúng 100% `Passes.price` vào ví; mỗi vé tối đa một bút toán `PASS_REFUND`.
- Vé đã kích hoạt hoặc đã hết `activate_before` không hủy được.
- Lượt offline đi trước `cancelled_at` nhưng đồng bộ sau `cancelled_at` được tính như vé lượt, không kích hoạt lại vé đã hủy.
- Gửi lại cùng `idempotency_key` khi mua vé không tạo trùng giao dịch hay trừ tiền hai lần.
