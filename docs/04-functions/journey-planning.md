# Tìm địa điểm và gợi ý tuyến (`journey-planning`)

Tính năng: F12 · Gói: P06, P07 · Trạng thái: đã làm (2026-12-24).

Quyết định và lý do: [đặc tả 8.27](../00-dac-ta-tong-quan.md). Cách tính giá: [fare-calculation](fare-calculation.md). API: [moc-4](../06-api/moc-4.md).

## Đầu vào
- Từ khóa tìm địa điểm (từ 2 ký tự), kèm vị trí hiện tại nếu khách cho phép.
- Điểm đi, điểm đến: chọn từ kết quả tìm, vị trí hiện tại, hoặc chấm trên bản đồ. Không cần đăng nhập.

## Đầu ra
- Tối đa 10 địa điểm: tên, địa chỉ, loại, tọa độ, khoảng cách.
- Tối đa 5 phương án: các chặng đi bộ và đi xe, trạm lên/xuống, số trạm, thời gian ước tính, giá, đường vẽ trên bản đồ.

## Tìm địa điểm
- Nguồn: `Places` (Overture Maps, khu vực TP.HCM) và `Stops`. Tìm trong database của mình, không gửi từ khóa ra ngoài.
- Không phân biệt dấu, hoa thường; sai chính tả nhẹ vẫn ra.
- Thứ tự: khớp tên (cả tên, đầu tên, chứa đủ từ) → địa chỉ chứa đủ từ → gần đúng theo độ giống. Tên trùng ở nhiều nơi thì nơi được nhiều địa điểm xung quanh nhắc tên đứng trước (Chợ Bến Thành thật trước cửa hàng cùng tên).
- Bằng nhau thì xét loại địa điểm (nơi chính trước bộ phận bên trong), rồi khoảng cách nếu biết vị trí khách, rồi độ tin cậy.
- Bỏ địa điểm có độ tin cậy dưới 0,4 khi nạp. Gộp mục trùng tên trong khoảng 100 m.
- Không thấy thì khách chấm điểm trên bản đồ.

## Gợi ý tuyến
1. Lấy các trạm trong bán kính đi bộ quanh điểm đi và điểm đến; không có thì trả "Chưa có tuyến phù hợp" kèm trạm gần nhất.
2. Ghép phương án **đi thẳng** hoặc **chuyển một lần**. Trạm xuống luôn sau trạm lên theo `seq` của cùng chiều.
3. Chuyển tuyến: hai trạm trùng nhau hoặc cách nhau trong mức đi bộ khi chuyển. Không gợi ý chuyển sang chiều ngược của chính tuyến đó.
4. Thời gian = đi bộ + chờ xe + chạy xe. Khoảng cách đi bộ = đường thẳng × 1,3. Quãng đường xe theo `RouteShapes`, thiếu thì theo đường thẳng giữa các trạm × 1,3.
5. Xếp theo thời gian cộng phạt chuyển tuyến; gắn nhãn "Nhanh nhất", "Ít đi bộ", "Rẻ nhất". Bỏ phương án cùng tuyến, cùng trạm trùng nhau. Bỏ phương án thua hoặc bằng một phương án khác ở mọi mặt (thời gian, đi bộ, giá, số lần chuyển).
6. Hai điểm gần nhau hơn quãng tới trạm gần nhất, và không quá `JOURNEY_WALK_MAX_M`, thì trả thêm phương án chỉ đi bộ.

**Giá:** gọi đúng hàm tính giá của `fare_wallet`, không viết công thức thứ hai. Mỗi chặng hiện hai số: **cần có khi lên** (bậc cao nhất với tuyến theo số trạm) và **giá sau khi xác nhận xuống**. Có tính miễn chặng 2 khi còn trong thời gian chuyển tuyến. Tuyến tắt hết cách xuống thì hai số bằng nhau. Luôn ghi "ước tính", chưa áp ưu đãi tài khoản, vé kỳ và trần.

Tham số ở `FarePolicies`:

| Tham số | Mặc định |
|---|---|
| `JOURNEY_WALK_MAX_M` (đi bộ tới trạm) | 700 |
| `JOURNEY_TRANSFER_WALK_M` (đi bộ khi chuyển) | 300 |
| `JOURNEY_WALK_KMH` / `JOURNEY_BUS_KMH` | 4,5 / 18 |
| `JOURNEY_WAIT_MIN` (chờ mỗi lần lên xe) | 10 |
| `JOURNEY_TRANSFER_PENALTY_MIN` (chỉ để xếp hạng) | 10 |

Chưa số nào được đo thực tế.

## Riêng tư
- Từ khóa và tọa độ gửi bằng thân `POST`, không nằm trong URL, vì URL bị ghi vào nhật ký nginx.
- Không lưu điểm đi, điểm đến, từ khóa ở server. Lịch sử tìm chỉ nằm trên máy khách, xóa được.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Không có trạm trong bán kính | "Chưa có tuyến phù hợp", hiện trạm gần nhất và khoảng cách |
| Điện thoại mất mạng | Báo mất mạng; vẫn xem tuyến, trạm đã lưu ([route-map-crowding](route-map-crowding.md)) |
| Chưa cấp quyền vị trí | Khách tự chọn điểm đi |
| Điểm nằm ngoài khu vực dữ liệu | Từ chối, báo khu vực phục vụ |
| Nền bản đồ không tải được | Vẫn hiện danh sách phương án, trạm và đường tuyến |
| Địa điểm đã đóng cửa hoặc sai chỗ | Chấp nhận: nguồn gần như không có trạng thái đóng cửa; khách chấm điểm trên bản đồ |

## Giới hạn
- Chỉ gợi ý tuyến có trong database: hiện 5 tuyến mẫu. Đo ngày 2026-12-24: 30% địa điểm (115.680/379.597) nằm trong 700 m quanh trạm của 5 tuyến này. Nạp thêm tuyến là việc riêng, cần gán giá mẫu.
- Không dùng giờ trong lịch chạy để tính thời gian: lịch mẫu ghi mọi chuyến 50 phút. Không báo xe sắp tới.

## Tiêu chí nghiệm thu
- "cho ben thanh" và "benh vien cho ray" ra đúng nơi chính ở dòng 1; tập 30 tên thử có ít nhất 24 tên đúng trong 5 dòng đầu.
- Không phương án nào đi ngược `seq` hoặc chuyển quá một lần.
- Giá mỗi chặng khớp API xem trước giá; chặng 2 trong thời gian chuyển tuyến là 0đ.
- Tắt Internet ở server vẫn tìm được địa điểm và tuyến.
- Nhật ký nginx và backend không chứa từ khóa hay tọa độ của khách.
- Trang thông tin và màn bản đồ có ghi nguồn Overture Maps và OpenStreetMap.
