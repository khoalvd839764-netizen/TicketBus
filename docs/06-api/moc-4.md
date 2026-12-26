# Hợp đồng API Mốc 4

Trạng thái: chuẩn cho mốc 4 (`BE14`, `BE15`, `FE13`, `FE14`), viết 2026-12-24, đã làm cả hai mục. Bổ sung tiếp [moc-2-3.md](moc-2-3.md).

Quy ước chung: [README.md](README.md). Kiểu TypeScript đặt ở `packages/api-client/src/types/m4.ts` khi làm `FE13`.

## 1. Báo xuống xe lên POS (`BE14`, `FE13`)
Quy tắc: [exit-confirm](../04-functions/exit-confirm.md) mục "Báo lên POS". Module: `pos_ops`.

| Phương thức | Đường dẫn | Vai trò | Mã lỗi |
|---|---|---|---|
| POST | `/api/v1/passenger/exit-signals` | `PASSENGER` | `NO_OPEN_BOARDING`, `EXIT_METHOD_DISABLED`, `TRIP_ENDED`, `VALIDATION_ERROR` |
| GET | `/api/v1/passenger/exit-signals/{signal_id}` | `PASSENGER` | `NOT_FOUND` |
| GET | `/api/v1/pos/exit-signals?trip_id=` | `CREW` | `TRIP_NOT_FOUND` |

- `POST /passenger/exit-signals`: thân `{ signal_id, scan_on_id, lat?, lng?, accuracy_m? }`; trả `{ signal_id, stop: { seq, name } | null, delivered }`.
  - `scan_on_id` phải là lượt của chính khách, chưa xuống, còn trong `EXIT_MATCH_HOURS`. Của người khác trả `NO_OPEN_BOARDING`, không cho biết lượt đó có tồn tại.
  - Mỗi lượt lên tối đa một tín hiệu: gửi lại (kể cả `signal_id` khác, kể cả đồng thời) trả tín hiệu cũ, POS không kêu thêm.
  - `stop`: trạm gần tọa độ nhất nằm sau trạm lên. Thiếu tọa độ, thiếu sai số hoặc sai số quá `EXIT_MAX_ACCURACY_M` thì `null`. Tọa độ không được lưu.
  - Mã HTTP: 409 cho `NO_OPEN_BOARDING`, `EXIT_METHOD_DISABLED`, `TRIP_ENDED`; 422 cho `VALIDATION_ERROR`, gồm cả `signal_id` đã thuộc lượt khác.
  - Không động tới ví, lượt đi hay tiền hoàn.
- `GET /passenger/exit-signals/{signal_id}`: trả `{ signal_id, stop, delivered }`. `delivered = true` khi POS đã nhận. App hỏi mỗi 2 giây, tối đa 10 giây; hết thời gian thì báo "Chưa báo được tới xe".
- `GET /pos/exit-signals`: chỉ nhận từ máy đang giữ ca mở có `trip_id` đó. Trả `{ items: [{ id, stop: { seq, name } | null, created_at }] }`, gồm **mọi** tín hiệu của chuyến trong `EXIT_SIGNAL_TTL_S` (60) giây gần nhất; lần trả đầu tiên ghi `delivered_at`.
  - POS tự bỏ tín hiệu đã hiện theo `id`. Không dùng con trỏ tăng dần: giao dịch commit lệch thứ tự có thể làm sót tín hiệu.
  - Không trả tên, số điện thoại, mã khách hay mã lượt.
  - POS gọi mỗi 3 giây khi có mạng, đang trong chuyến và tuyến bật `APP`. Lỗi mạng thì bỏ lần đó.

## 2. Tìm địa điểm và gợi ý tuyến (`BE15`, `FE14`)
Quy tắc: [journey-planning](../04-functions/journey-planning.md). Công khai, giới hạn số lần gọi ở nginx.

| Phương thức | Đường dẫn | Module | Mã lỗi |
|---|---|---|---|
| POST | `/api/v1/passenger/public/places/search` | `route_crowding` | `VALIDATION_ERROR` |
| POST | `/api/v1/passenger/public/journeys/search` | `fare_wallet` | `OUT_OF_SERVICE_AREA`, `VALIDATION_ERROR` |
| GET | `/api/v1/passenger/public/routes/{route_id}/shape?direction=` | `route_crowding` | `NOT_FOUND` |

- `POST /places/search`: thân `{ q, near?: { lat, lng }, limit? }` (`q` 2–80 ký tự, `limit` tối đa 10); trả `{ items: [{ id, kind: "PLACE" | "STOP", name, address, category, lat, lng, distance_m }] }`.
- `POST /journeys/search`: thân `{ from: { lat, lng }, to: { lat, lng } }`; trả:
  - `options[]`: `{ labels: ("FASTEST" | "LEAST_WALK" | "CHEAPEST")[], duration_min, walk_m, transfers, fare: { min_balance, expected }, legs[] }`.
  - Chặng đi bộ: `{ mode: "WALK", distance_m, duration_min, path }`.
  - Chặng đi xe: `{ mode: "BUS", route: { id, ref, name }, direction, from_stop, to_stop, stops_count, wait_min, duration_min, fare: { on_board, expected, free_transfer }, path }`; trạm gồm `{ seq, name, lat, lng }`.
  - `on_board`: số thật sự thu khi lên, đã trừ thấp điểm; chặng miễn chuyển tuyến là 0. `expected`: giá sau khi xác nhận xuống; tuyến không có cách xuống thì bằng `on_board`.
  - `min_balance`: số dư nhỏ nhất để đi hết, có xét tiền hoàn chặng trước về ví trước khi lên chặng sau.
  - `path`: mảng `[lat, lng]`. `nearest_stop`: `{ name, lat, lng, distance_m }`, chỉ có khi `options` rỗng.
  - Không có phương án là kết quả bình thường: HTTP 200, `options: []`.
- `GET /routes/{route_id}/shape`: trả `{ route_id, direction, path }`; bản đang hiệu lực.
- `fare_wallet` nhận phương án từ `route_crowding` rồi gắn giá, vì module chỉ gọi theo một chiều ([00-architecture](../00-architecture/README.md)).

## 3. Báo xe đón
Quy tắc: [pickup-request](../04-functions/pickup-request.md). Module: `pos_ops`.

| Phương thức | Đường dẫn | Vai trò | Mã lỗi |
|---|---|---|---|
| POST | `/api/v1/passenger/pickup-requests` | `PASSENGER` | `PICKUP_TOO_FAR`, `PICKUP_LOCATION_UNSURE`, `PICKUP_ROUTE_CHANGED`, `PICKUP_RATE_LIMITED`, `VALIDATION_ERROR` |
| GET | `/api/v1/passenger/pickup-requests/{request_id}` | `PASSENGER` | `NOT_FOUND` |
| POST | `/api/v1/passenger/pickup-requests/{request_id}/close` | `PASSENGER` | `NOT_FOUND` |
| GET | `/api/v1/pos/pickup-requests?trip_id=&stop_seq=` | `CREW` | `TRIP_NOT_FOUND` |

- `POST /passenger/pickup-requests`: thân `{ request_id, route_id, direction, from_seq, to_seq, lat, lng, accuracy_m, is_mocked? }`. Trùng `request_id` trả yêu cầu cũ; mã khác thì thay yêu cầu đang mở. Mã HTTP: 409 cho ba mã đầu, 429 cho `PICKUP_RATE_LIMITED`.
- Ba endpoint của khách cùng trả `{ request_id, status, stop: { seq, name }, routes: [ref], expires_at, delivered, nearest_bus: { route_ref, stops_away } | null, show_stops }`.
  - `status`: `OPEN`, `BOARDED`, `CANCELLED`, `LEFT_STOP`, `REPLACED`, `EXPIRED`.
  - `delivered`: ngay lúc này có xe đang hiện yêu cầu, không phải "đã từng". `nearest_bus` chỉ tính xe vừa hỏi trong 20 giây.
- `close`: thân `{ reason: "CANCELLED" | "LEFT_STOP" | "BOARDED" }`; đã đóng thì giữ lý do cũ.
- `GET /pos/pickup-requests`: `stop_seq` là trạm POS đang ở, server ghi lại để tính xe còn mấy trạm. Trả `{ items: [{ stop: { seq, name }, stops_away, waiting }] }`, không có mã yêu cầu hay thông tin khách. POS hỏi mỗi 5 giây khi có mạng và đang trong chuyến, ở mọi tuyến.

## 4. Đường đi bộ
Công khai, giới hạn số lần gọi ở nginx. Module: `route_crowding`.

| Phương thức | Đường dẫn | Mã lỗi |
|---|---|---|
| POST | `/api/v1/passenger/public/walk-route` | `WALK_ROUTE_UNAVAILABLE`, `OUT_OF_SERVICE_AREA`, `VALIDATION_ERROR` |

- Thân `{ from: { lat, lng }, to: { lat, lng } }`, tối đa 5 km. Trả `{ distance_m, path: [[lat, lng]], steps: [{ text, turn, distance_m, lat, lng }] }`; `text` là tiếng Việt, `turn` theo OSRM.
- 503 `WALK_ROUTE_UNAVAILABLE` khi dịch vụ tắt, quá 1,5 giây hoặc không có lối đi: app chỉ hướng thẳng.

## Báo khẩn cấp
Hành vi: [sos-incident](../04-functions/sos-incident.md).

| Phương thức | Đường dẫn | Vai trò | Ghi chú |
| --- | --- | --- | --- |
| POST | `/api/v1/pos/incidents` | `CREW` | `{id, shift_id, trip_id?, kind?, lat?, lng?, pressed_at}`; trùng `id` trả bản đã có |
| POST | `/api/v1/pos/incidents/{id}` | `CREW` | `{kind?, false_alarm?}`; chỉ người bấm, khi chưa đóng (`INCIDENT_RESOLVED`) |
| GET | `/api/v1/pos/incidents/{id}` | `CREW` | trạng thái, tên người nhận |
| GET | `/api/v1/admin/incidents` | `MANAGER` (đơn vị, Trung tâm), `ADMIN` chỉ xem | báo động chưa đóng; `escalated` = Trung tâm phải báo (chưa ai nhận, và là khẩn cấp hoặc đã quá hạn) |
| GET | `/api/v1/admin/incidents/history` | `MANAGER`, `ADMIN` chỉ xem | cả báo động đã đóng; `from`, `to` (ngày giờ Việt Nam), `kind`, `cursor`, `limit` |
| POST | `/api/v1/admin/incidents/{id}/ack` | `MANAGER` | nhận lần hai trả người đã nhận |
| POST | `/api/v1/admin/incidents/{id}/resolve` | `MANAGER` | `{note, false_alarm?}`; `note` bắt buộc |

Trả về `Incident`: `id, kind, status, false_alarm, pressed_at, received_at, route_ref, vehicle_plate, user_name, lat, lng, acked_at, acked_by_name, resolved_at, resolution_note, resolved_by_name, company_name, escalated`. Báo động của đơn vị khác trả `NOT_FOUND`.

