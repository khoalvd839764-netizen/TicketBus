# Tính giá một lượt (`fare-calculation`)

Tính năng: F5, F6, F7, F8 · Gói: P04 · Trạng thái: đặc tả đã viết (2026-12-20); đổi vùng sang bậc số trạm (2026-12-21).

Thứ tự 7 bước, giá trị mặc định, nơi tính (online / offline): [đặc tả mục 5](../00-dac-ta-tong-quan.md). File này mô tả đầu vào, đầu ra và các trường hợp biên.

## Đầu vào
- Lượt: tuyến, thời điểm (đã chỉnh lệch giờ), trạm lên (và trạm xuống nếu có xác nhận xuống, [exit-confirm](exit-confirm.md)), phương thức. Trạm do server xác định từ `lat/lng` của lượt quét; `stop_seq` POS gửi để đối chiếu ([đặc tả 8.14](../00-dac-ta-tong-quan.md)).
- Bảng giá có hiệu lực tại thời điểm lượt đi (không phải lúc đồng bộ): `RouteVersions` (nhóm giá, cách tính của tuyến), `FareGroupPrices`, `FareStopBands`, `TimeBands`, `FarePolicies`.
- Khách: vé kỳ đang có (`Passes`), đối tượng ưu đãi còn hạn, lịch sử lượt trong ngày/tuần (cho chuyển tuyến và trần).

## Đầu ra
- `fare_charged` (đồng, số nguyên) và `fare_rule_applied` (bước nào quyết định giá, vd `PASS`, `OFF_PEAK`, `TRANSFER`, `CAP_DAY`).
- Bút toán sổ cái tương ứng (trừ lượt, hoàn chênh hoặc ghi nợ).

## Luồng
1. Lấy bảng giá theo thời điểm lượt đi.
2. Chạy bước 1–6; bước nào ra 0đ thì dừng (vé kỳ, miễn vé, chuyển tuyến).
3. Bước 7: trừ ví/thẻ. Online thiếu tiền → từ chối; offline → ghi nợ khi đồng bộ.
4. **POS offline** không tính giá; server tính đủ 6 bước khi đồng bộ, theo thời điểm lượt đi. POS chỉ biết giá vé lẻ niêm yết (giá gốc nhóm giá của tuyến).

## Trường hợp biên
| Tình huống | Quy tắc |
|---|---|
| Tuyến đồng giá | Bước 1 là giá nhóm giá; không có xác nhận xuống |
| Nhóm đồng giá (trẻ em, hoặc nhóm khác khi cấu hình đồng giá) | Lấy đúng giá đồng giá trên mọi tuyến; không áp thấp điểm, chuyển tuyến, trần, xác nhận xuống. Vé kỳ còn hạn vẫn được ưu tiên (bước 2) |
| Lượt trẻ em | Trừ ví phụ huynh, không tính vào trần hay chuyển tuyến của phụ huynh |
| Tuyến theo số trạm, khi lên | Bước 1 dùng bậc cao nhất có thể đi trên tuyến (theo số trạm của chiều đang chạy), rồi chạy tiếp bước 2–6; số thu khi lên là giá sau ưu đãi |
| Nhiều ưu đãi cùng lúc (thấp điểm + đối tượng) | Cộng dồn theo thứ tự bước, làm tròn xuống 1.000đ sau mỗi bước ([đặc tả mục 5](../00-dac-ta-tong-quan.md)) |
| Không xác nhận xuống | Giữ giá đã trừ khi lên, không phạt |
| Xác nhận xuống | Ghép với lượt lên chưa ghép gần nhất của cùng tài khoản trong 3 giờ trước đó (đầu đọc cửa ra: thêm điều kiện cùng biển số; app: trạm xuống phải thuộc tuyến và chiều của lượt lên); số trạm = `seq` xuống − `seq` lên; chạy lại bước 1–6 với bậc thực đi, ghi bút toán hoàn chênh (không sửa lượt lên) |
| Xác nhận xuống không ghép được | Không hoàn, chỉ ghi lượt |
| Trạm POS báo lệch trạm theo GPS quá 3 trạm | Vẫn tính theo GPS, đánh dấu nghi vấn cho Quản lý Trung tâm |
| Không có GPS | Dùng `stop_seq` POS gửi |
| Tài khoản đang nợ được hoàn chênh | Tiền hoàn trừ vào nợ trước |
| Tuyến theo số trạm, online, số dư < giá bậc cao nhất sau ưu đãi | Từ chối (bước 7), kể cả khi khách định đi ngắn; App Hành khách cảnh báo trước ([đặc tả mục 4](../00-dac-ta-tong-quan.md)) |
| Bảng giá đổi trong ngày | Mỗi lượt dùng bảng giá có hiệu lực tại thời điểm lượt đó |
| Lượt offline về muộn làm đổi thứ tự lịch sử | Server tính lại các lượt sau nó trong cùng ngày/tuần (chuyển tuyến, trần), ghi bút toán chênh lệch |
| Ưu đãi HSSV hết hạn 30/9 | Từ 1/10 tính giá thường |
| Giá sau giảm % ra số lẻ | Làm tròn xuống đến 1.000đ (vd 5.600đ → 5.000đ) |
| Kỳ tính trần | Trần ngày: 0h–24h; trần tuần: thứ Hai – Chủ nhật |
| Vé lẻ tiền mặt | Giá niêm yết của tuyến (bước 1; tuyến theo số trạm là bậc cao nhất), không thấp điểm, không chuyển tuyến, không tính trần, không hoàn chênh |

## Tiêu chí nghiệm thu
- Bộ test cho từng bước với các giá trị mặc định ở đặc tả mục 5.
- Cùng một lượt, đi online hay offline đều ra cùng giá sau khi đồng bộ.
- Đổi bảng giá có ngày hiệu lực trong tương lai không ảnh hưởng lượt trước ngày đó.
