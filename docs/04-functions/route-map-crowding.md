# Bản đồ tuyến, độ đông và đánh giá chuyến (`route-map-crowding`)

Tính năng: F11 · Gói: P06, P07, P10 · Trạng thái: đặc tả đã viết (2026-12-22).

Nguồn chuẩn: [đặc tả mục 4, 6](../00-dac-ta-tong-quan.md), [06-api](../06-api/README.md), [03-rbac](../03-rbac/README.md).

## Ngưỡng độ đông (chốt 2026-12-22)
Đọc từ bảng cấu hình `FarePolicies` (không gán cứng trong code):
- `CROWDING_LOW_PCT` = `40` (% sức chứa xe)
- `CROWDING_HIGH_PCT` = `75` (% sức chứa xe)
- `CROWDING_DEFAULT_SEATS` = `50` (dùng khi xe chưa khai báo `Vehicles.seats`)

Quy tắc phân loại theo tỉ lệ `estimated_onboard / seats`:
- **Vắng (`LOW`):** `< 40%`
- **Vừa (`MEDIUM`):** `40%` đến `75%` (gồm hai đầu mút)
- **Đông (`HIGH`):** `> 75%`

Độ đông hiển thị cho khách chưa đăng nhập là số ước tính theo tuyến/chuyến, không gắn với cá nhân.

## Đầu vào
- **Xem tuyến, trạm, giá ước tính, độ đông (`/api/v1/passenger/public/...`):** không cần đăng nhập; bộ lọc tùy chọn (`ref`, từ khóa tên trạm, chiều `OUT`/`BACK`, `from_seq`, `to_seq`).
- **Đánh giá chuyến (cần đăng nhập `PASSENGER`):** `scan_log_id` (lượt của chính khách), `crowd` (`LOW` | `MEDIUM` | `HIGH`), `stars` (tùy chọn `1–5`).

## Đầu ra
- Danh sách tuyến, chi tiết tuyến (tên, đơn vị khai thác, cách tính `FLAT`/`STOP_COUNT`, mức tối thiểu khi lên, danh sách trạm theo thứ tự `seq` + tọa độ `lat/lng`).
- Giá ước tính (ghi rõ "ước tính", nếu chưa đăng nhập thì chưa áp ưu đãi tài khoản).
- Mức độ đông hiện tại của tuyến/chuyến (`LOW` | `MEDIUM` | `HIGH`, nhãn Vắng/Vừa/Đông, thời điểm cập nhật).
- Bản ghi `TripRatings` khi khách gửi đánh giá sau chuyến.

## Luồng chính
### 1. Tra cứu tuyến, bản đồ và độ đông (công khai)
1. Gateway áp giới hạn số lần gọi cho endpoint `/api/v1/passenger/public/...`.
2. Server trả danh sách tuyến và trạm từ `Routes`, `RouteStops`, `Stops` (chỉ bản đang hiệu lực), kèm phiên bản giá hiện hành từ `RouteVersions`, `FareGroupPrices`, `FareStopBands`.
3. Server ước tính số khách đang trên xe từ `TripOccupancy` (`max(0, boarded - exited)`) chia cho `Vehicles.seats` (hoặc `CROWDING_DEFAULT_SEATS` nếu chưa có), đối chiếu ngưỡng `CROWDING_LOW_PCT`/`CROWDING_HIGH_PCT` để trả `LOW`/`MEDIUM`/`HIGH`; kết hợp thêm dữ liệu `TripRatings` gần nhất nếu có.
4. App Hành khách vẽ tuyến trên Leaflet (MapTiler, dự phòng tile OSM) và lưu cache tuyến/trạm/giá xuống máy kèm dòng "cập nhật lúc …" để xem được khi mất mạng.

### 2. Xem trước giá vé
1. Khách chọn tuyến (và trạm lên, trạm xuống nếu tuyến `STOP_COUNT`).
2. Server tính giá gốc, giờ thấp điểm và ưu đãi tài khoản (nếu có phiên đăng nhập) theo [fare-calculation](fare-calculation.md).
3. Trả kết quả kèm ghi chú "ước tính" (chuyển tuyến và trần ngày/tuần do server áp khi đi thật).

### 3. Đánh giá chuyến sau khi đi
1. Sau chuyến đã kết thúc (không bắt buộc), khách chọn độ đông (`LOW`/`MEDIUM`/`HIGH`) và tùy chọn 1–5 sao.
2. Server kiểm `scan_log_id` thuộc đúng `user_id`, chưa từng đánh giá (`scan_log_id` là PK của `TripRatings`).
3. Lưu vào `TripRatings` làm dữ liệu bổ sung cho độ đông.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Vượt giới hạn gọi API công khai | Nginx gateway trả `429` |
| Không tìm thấy tuyến hoặc trạm | Trả `404` |
| Mất mạng trên App Hành khách | Hiển thị cache gần nhất với nhãn "cập nhật lúc …" |
| Đánh giá lượt của người khác | Trả `404` |
| Đánh giá trùng `scan_log_id` hoặc `stars` ngoài 1–5 | Từ chối `409` / `400` |
| Chuyến chưa có dữ liệu `TripOccupancy` hoặc chưa khai báo `seats` | Dùng `CROWDING_DEFAULT_SEATS` (50) hoặc trả trạng thái "chưa có dữ liệu" |

## Tiêu chí nghiệm thu
- Khách chưa đăng nhập xem được tuyến, trạm, giá ước tính và độ đông qua endpoint công khai có rate limit.
- Ngưỡng Vắng/Vừa/Đông và sức chứa mặc định đọc từ `FarePolicies`, đổi cấu hình có hiệu lực mà không sửa code.
- Độ đông hiển thị không chứa bất kỳ dữ liệu định danh cá nhân nào.
- Đánh giá chuyến chỉ nhận từ chủ lượt, lưu đúng `TripRatings`, không bắt buộc `stars`.
- Mất mạng trên App Hành khách vẫn xem được tuyến/trạm từ cache kèm thời điểm cập nhật.
