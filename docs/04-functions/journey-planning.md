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

## Hoạt ảnh và dẫn đường (chốt 2026-12-24, đổi 2026-12-26)
- **Hoạt ảnh:** trên bản đồ, người đi bộ rồi xe buýt lần lượt chạy dọc từng chặng tới đúng trạm, bản đồ tự phóng vào chặng đang chạy. Khách chạm bản đồ thì thôi tự chuyển khung nhìn. Chạm một chặng trong "Chi tiết chặng" thì chỉ chạy chặng đó. Máy bật giảm chuyển động thì đứng yên.
- **Hình theo bước khi hướng dẫn:** đi bộ → đứng chờ ở trạm → ngồi trên xe. Khách ở trong 300 m quanh chặng thì hình nằm ở vị trí GPS thật; ở xa (xem thử) thì chạy mẫu dọc chặng.
- **"Bắt đầu":** dẫn từng chặng bằng GPS: đi bộ tới trạm → chờ xe, [báo xe đón](pickup-request.md) → ngồi trên xe → đi bộ tiếp. Bản đồ bám vị trí khách; khách kéo bản đồ thì thôi bám, có nút quay về. Nút "Dừng" luôn có.
- **Đi bộ theo phố:** đường và chỗ rẽ do OSRM tự chạy tính trên dữ liệu OpenStreetMap ([đặc tả 8.30](../00-dac-ta-tong-quan.md)), hiện chỗ rẽ kế và quãng còn lại. Lệch đường quá 35 m cộng sai số GPS ba lần đo liền thì tự tính lại, cách nhau ít nhất 15 giây. Không có đường (mất mạng, dịch vụ tắt) thì chỉ hướng thẳng và app nói rõ.
- **Đi nhầm xe hoặc quá trạm:** app nhắc và có nút "Tìm đường lại từ đây"; không tự đổi phương án.
- Tự chuyển bước: đi bộ còn cách đích 35 m; lên xe khi chạy từ 4 m/s, rời trạm 100 m và bám đường tuyến; xuống khi cách trạm 60 m. Sai số GPS trên 60 m thì không tự chuyển. Các ngưỡng này **chưa đo ngoài đường**.
- Còn 500 m tới trạm xuống thì rung và báo "Chuẩn bị xuống xe". Lệch đường tuyến quá 300 m thì nhắc kiểm tra lại xe.
- Luôn có nút tự chuyển bước, dùng được khi không có GPS. Hướng dẫn không tự xác nhận xuống xe để hoàn tiền: chỉ mở màn [exit-confirm](exit-confirm.md).
- Chỉ chạy khi màn đang mở; không xin quyền vị trí chạy nền.

## Riêng tư
- Vị trí lúc dẫn đường xử lý trên máy, chỉ gửi về server của mình khi tính đường đi bộ, tìm lại đường và báo xe đón; server không lưu, không gửi bên thứ ba. Lộ trình đang đi chỉ giữ trong bộ nhớ, tắt app là mất.
- Từ khóa và tọa độ gửi bằng thân `POST`, không nằm trong URL, vì URL bị ghi vào nhật ký nginx.
- Không lưu điểm đi, điểm đến, từ khóa ở server. Lịch sử tìm chỉ nằm trên máy khách, xóa được.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Không có trạm trong bán kính | "Chưa có tuyến phù hợp", hiện trạm gần nhất và khoảng cách |
| Điện thoại mất mạng | Báo mất mạng; vẫn xem tuyến, trạm đã lưu ([route-map-crowding](route-map-crowding.md)) |
| Chưa cấp quyền vị trí | Khách tự chọn điểm đi |
| Điểm nằm ngoài khu vực dữ liệu | Từ chối, báo khu vực phục vụ |
| Dịch vụ đi bộ tắt hoặc chậm quá 1,5 giây | Chỉ hướng thẳng, thử lại mỗi 15 giây |
| Mạng của khách không tới được OpenStreetMap (có nhà mạng không phân giải được tên miền này) | App tự lấy ảnh nền qua máy chủ của mình (`/tiles/`), nhớ lựa chọn tới khi tắt app |
| Nền bản đồ không tải được | Vẫn hiện danh sách phương án, trạm và đường tuyến |
| Địa điểm đã đóng cửa hoặc sai chỗ | Chấp nhận: nguồn gần như không có trạng thái đóng cửa; khách chấm điểm trên bản đồ |

## Giới hạn
- Chỉ gợi ý tuyến có trong database. Seed mặc định có 5 tuyến mẫu; `bash scripts/tb.sh load-routes` nạp thêm 175 tuyến OSM ([05-database](../05-database/README.md)). Đo ngày 2026-12-24: 30% địa điểm nằm trong 700 m quanh trạm khi có 5 tuyến, 87% khi có đủ.
- Không dùng giờ trong lịch chạy để tính thời gian: lịch mẫu ghi mọi chuyến 50 phút. Chỉ báo xe còn mấy trạm sau khi khách [báo xe đón](pickup-request.md), không báo số phút.
- Đường đi bộ theo dữ liệu OpenStreetMap nên có thể thiếu hẻm. Khoảng cách đi bộ lúc gợi ý tuyến vẫn là ước tính ở bước 4.

## Tiêu chí nghiệm thu
- "cho ben thanh" và "benh vien cho ray" ra đúng nơi chính ở dòng 1; tập 30 tên thử có ít nhất 24 tên đúng trong 5 dòng đầu.
- Không phương án nào đi ngược `seq` hoặc chuyển quá một lần.
- Giá mỗi chặng khớp API xem trước giá; chặng 2 trong thời gian chuyển tuyến là 0đ.
- Tắt Internet ở server vẫn tìm được địa điểm và tuyến.
- Nhật ký nginx và backend không chứa từ khóa hay tọa độ của khách.
- Trang thông tin và màn bản đồ có ghi nguồn Overture Maps và OpenStreetMap.
