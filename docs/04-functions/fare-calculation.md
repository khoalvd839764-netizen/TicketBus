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
| Lượt xuống có `stop_seq_off <= stop_seq_on` (quên kết thúc chuyến chạy ngược chiều hoặc sai GPS) | Không tính số trạm âm; giữ giá đã trừ khi lên và đánh dấu nghi vấn để kiểm tra |
| Xác nhận xuống | Ghép với lượt lên chưa ghép gần nhất của cùng tài khoản trong 3 giờ trước đó (đầu đọc cửa ra: thêm điều kiện cùng biển số, trừ chuyến lên bị sự cố; app: trạm xuống phải thuộc tuyến và chiều của lượt lên); số trạm = `seq` xuống − `seq` lên; chạy lại bước 1–6 với bậc thực đi, ghi bút toán hoàn chênh (không sửa lượt lên) |
| Xác nhận xuống không ghép được | Không hoàn, chỉ ghi lượt |
| Trạm POS báo lệch trạm theo GPS quá 3 trạm | Vẫn tính theo GPS, đánh dấu nghi vấn cho Quản lý Trung tâm (Vé và khách hàng) |
| Không có GPS | Dùng `stop_seq` POS gửi |
| Tài khoản đang nợ được hoàn chênh | Tiền hoàn trừ vào nợ trước |
| Tuyến theo số trạm, online, số dư < giá bậc cao nhất sau ưu đãi | Từ chối (bước 7), kể cả khi khách định đi ngắn; App Hành khách cảnh báo trước ([đặc tả mục 4](../00-dac-ta-tong-quan.md)) |
| Bảng giá đổi trong ngày | Mỗi lượt dùng bảng giá có hiệu lực tại thời điểm lượt đó |
| Lượt offline về muộn làm đổi thứ tự lịch sử | Server tính lại các lượt sau nó (chuyển tuyến, trần, kích hoạt vé kỳ), ghi bút toán chênh lệch; kết quả không phụ thuộc thứ tự đồng bộ, trừ lượt đã được 0đ nhờ vé kỳ thì giữ 0đ ([pass-purchase](pass-purchase.md)). Xác nhận xuống cũng tính lại các lượt sau theo cách này |
| Ưu đãi HSSV hết hạn 30/9 | Từ 1/10 tính giá thường |
| Giá sau giảm % ra số lẻ | Làm tròn xuống đến 1.000đ (vd 5.600đ → 5.000đ) |
| Kỳ tính trần | Trần ngày: 0h–24h; trần tuần: thứ Hai – Chủ nhật. Đi nhiều nhóm giá: mục "Trần giá" |
| Vé lẻ tiền mặt | Giá niêm yết của tuyến (bước 1; tuyến theo số trạm là bậc cao nhất), không thấp điểm, không chuyển tuyến, không tính trần, không hoàn chênh |

## Trần giá (bước 6)
Chốt 2026-12-22. Tính riêng cho kỳ ngày và kỳ tuần, rồi lấy mức thu thấp hơn.

- **Giá xét trần** của một lượt = giá bước 1 sau ưu đãi đối tượng (bước 4), không trừ giảm giờ thấp điểm. Sinh viên đi tuyến 6.000đ: 3.000đ.
- **Trần của kỳ** = số lượt cấu hình × giá xét trần cao nhất trong các lượt của kỳ, tính cả lượt đang xét.
- **Thu lượt này** = số nhỏ hơn giữa giá sau bước 5 và (trần của kỳ − tổng đã thu trong kỳ), không âm.
- Chỉ tính các lượt đi tới bước 6: bỏ qua lượt dùng vé kỳ, miễn vé, đồng giá, chuyển tuyến miễn phí, vé lẻ.
- Tuyến theo số trạm: dùng bậc cao nhất khi lên, tính lại theo bậc thực đi khi xác nhận xuống.

Ví dụ trần ngày 3 lượt, khách thường:

| Lượt | Giá | Trần lúc đó | Đã thu trước | Thu |
|---|---|---|---|---|
| 1–3, tuyến 6.000đ | 6.000đ | 18.000đ | 0 → 12.000đ | 6.000đ mỗi lượt |
| 4, tuyến 6.000đ | 6.000đ | 18.000đ | 18.000đ | 0đ |
| 5, tuyến 15.000đ | 15.000đ | 45.000đ | 18.000đ | 15.000đ |
| 6, tuyến 15.000đ | 15.000đ | 45.000đ | 33.000đ | 12.000đ |

**Cấu hình:** Quản lý Trung tâm (Khai thác) soạn, Admin duyệt ([change-approval](change-approval.md)); Quản lý đơn vị không chỉnh được, vì giá áp cho toàn mạng.

| Tham số ở `FarePolicies` | Mặc định |
|---|---|
| `CAP_DAY_ENABLED`, `CAP_WEEK_ENABLED` | bật |
| `CAP_DAY_RIDES` | 3 |
| `CAP_WEEK_RIDES` | 15 |

- Thay đổi trần tuần chỉ có hiệu lực từ thứ Hai, để một tuần không dùng hai mức.
- Công thức cố định, không cho chọn cách tính khác: mỗi cách là một thuật toán phải kiểm thử riêng.
- Mọi con số trong tính giá đọc từ cấu hình, không gán cứng trong code.

## Tiêu chí nghiệm thu
- Bảng ví dụ ở mục "Trần giá" ra đúng từng dòng; đổi số lượt hoặc tắt trần từ ngày hiệu lực thì áp đúng mà không sửa code.
- Bộ test cho từng bước với các giá trị mặc định ở đặc tả mục 5.
- Cùng một lượt, đi online hay offline đều ra cùng giá sau khi đồng bộ.
- Đổi bảng giá có ngày hiệu lực trong tương lai không ảnh hưởng lượt trước ngày đó.
