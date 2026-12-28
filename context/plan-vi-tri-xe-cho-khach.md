# Kế hoạch: khách thấy xe buýt đang chạy trên bản đồ
Ngày: 2026-12-28 · Gói: P05, P06, P07, P08 (kèm P02) · Trạng thái: **người dùng cho làm (2026-12-29)**, chưa có code. Code giao `agy` Helium medium, khó mới dùng high.

**Chốt 2026-12-29:** chỉ hiện xe **đã bắt đầu chuyến** của **đúng tuyến trong phương án khách chọn** (đi tới UTH bằng tuyến 43 thì chỉ hiện xe 43). Bỏ màn chi tiết tuyến và bản đồ Tuyến; bỏ dòng báo cho nhân viên. Mọi tuyến gửi GPS (phải sửa đặc tả 8.29 ở đợt 0); khách chưa đăng nhập cũng thấy xe; có xe thật thì dừng xe hoạt ảnh ở chặng đó.

Nguồn: [pickup-request](../docs/04-functions/pickup-request.md), [exit-confirm](../docs/04-functions/exit-confirm.md), [journey-planning](../docs/04-functions/journey-planning.md), [đặc tả 8.29](../docs/00-dac-ta-tong-quan.md).

## Vì sao đổi đặc tả 8.29
[Đặc tả 8.29](../docs/00-dac-ta-tong-quan.md) đã chốt **không** bắt mọi tuyến gửi GPS 15 giây một lần, vì "tốn mạng mà không cần". Muốn có xe thật trên bản đồ ở tuyến đồng giá thì phải đổi quyết định này. Lý do nên đổi:
- Nay đã có chỗ cần: khách xem xe tới đâu.
- GPS mức cao đã chạy sẵn ở **mọi** chuyến (`mobile/pos/src/lib/api.tsx:626`), nên gửi thêm không tốn thêm pin cho GPS.
- POS đã gọi server mỗi 5 giây ở mọi tuyến (720 lần/giờ). Thêm 240 lần/giờ, ước tính 0,3 MB/giờ, chưa đo.

## Hiện trạng (đọc code, chưa chạy thử)
| Điều | Dẫn chứng |
|---|---|
| POS gửi vị trí 15 giây một lần, có mạng, đang trong chuyến; lần đo cũ quá 20 giây thì bỏ | `mobile/pos/src/lib/vehicleGps.ts:4,43` |
| **Tuyến đồng giá không gửi** | `vehicleGps.ts:22`, `mobile/pos/src/lib/api.tsx:676` |
| Database máy dev ngày 2026-12-28: 181 tuyến đồng giá, **1** tuyến theo số trạm | bảng `route_versions` |
| Mọi tuyến đều báo trạm đang ở mỗi 5 giây khi hỏi khách chờ; server chỉ lưu khi có khách đang báo xe | `mobile/pos/src/lib/api.tsx:739`, `pos_ops/application/pickup_service.py:197,236` |
| Vị trí lưu 35 ngày ở `vehicle_positions`, chỉ mục theo chuyến và biển số, không theo tuyến | `db/migrations/versions/0008_be07_fare_exit_passes.py:83`, `exit_signal_service.py:192` |
| Hoàn tiền xuống xe đọc bảng này theo chuyến **hoặc biển số** | `fare_wallet/infrastructure/repository.py:1103` |
| Đầu đọc cửa ra ghi vị trí không kèm mã chuyến | `exit_reader_service.py:904` |
| `nearest_bus` chỉ có tuyến và số trạm, chỉ khi khách đã đăng nhập và báo xe | `pickup_service.py:171` |
| Đổi `markers` là dựng lại cả WebView; `live` thì không, nhờ `injectJavaScript` | `features/routes/RoutesMap.tsx:68,89` |
| Bản đồ chỉ báo "đã dựng xong" khi có hoạt ảnh, nên màn chi tiết tuyến chưa bơm dữ liệu vào được | `logic/tourScript.ts:153`, `RoutesMap.tsx:127` |
| API công khai: 10 lần/giây mỗi IP, dồn 20 | `gateway/nginx.conf:1,51` |

## Hướng đề xuất
**Hai nguồn vị trí, làm nguồn dễ trước:**
1. **Theo trạm** (`STOP`): lấy trạm POS đang báo sẵn, vẽ xe ở tọa độ trạm đó. Dùng được cho mọi tuyến và **không phải cập nhật POS**.
2. **Theo GPS** (`GPS`): POS gửi tọa độ ở mọi tuyến, xe chạy mượt giữa các trạm. GPS mất hoặc sai số quá 50 m thì tự lùi về nguồn 1.

### 1. Màn nào, hiện gì
| Màn | Hiện |
|---|---|
| Tìm đường (`journey.tsx`) | Xe của chặng xe **đầu tiên** trong phương án đang chọn, chưa qua trạm lên, tối đa 3 xe gần nhất |
| Chờ xe (`guide.tsx`, bước `BOARD`) | Như trên, thêm nút "Xem xe" để khung bản đồ chứa cả trạm lẫn xe gần nhất |
| Chi tiết tuyến, bản đồ Tuyến, bước đang ngồi xe | **Không làm** (người dùng chốt: chỉ hiện xe của chuyến khách định đi) |

- Nhãn trên xe: số tuyến. Dòng chữ dưới bản đồ: "Xe gần nhất còn 4 trạm · đi Bến Thành · cập nhật 12 giây trước". Hướng chạy ghi bằng tên trạm cuối, không ghi "chiều đi".
- Vị trí theo trạm thì ghi "ở gần trạm Hàng Xanh", không giả vờ là tọa độ chính xác. Không báo số phút (đặc tả 8.29 giữ nguyên).
- Đang báo xe đón thì chỉ `PickupCard` nói số trạm, không hiện hai con số cạnh nhau.
- **Tránh nhầm với xe hoạt ảnh:** màn tìm đường đang có xe mẫu chạy dọc chặng. Có xe thật thì hoạt ảnh không chạy chặng xe đó nữa.

| Tình huống | App làm |
|---|---|
| Không có xe | "Chưa thấy xe nào của tuyến này đang tới. Có thể xe đang mất mạng." Không nói "không có xe" |
| Dữ liệu cũ 30–90 giây | Xe mờ đi, vẫn ghi "cập nhật 45 giây trước" |
| Cũ quá 90 giây, chuyến kết thúc | Bỏ xe khỏi bản đồ |
| Điện thoại khách mất mạng | "Mất mạng, vị trí xe có thể đã cũ", theo cùng hai mốc trên |

### 2. POS đổi gì
- Gửi vị trí ở **mọi** tuyến khi đang trong chuyến, vẫn 15 giây một lần, vẫn bỏ khi mất mạng. Thêm trường tùy chọn `stop_seq` vào `POST /pos/vehicle-positions`.
- `wantsVehiclePosition` giữ lại cho đầu đọc cửa ra, không đổi luật của đầu đọc.
- Màn đã được giữ sáng khi đang trong chuyến (2026-12-29). Không xin quyền vị trí chạy nền.
- Không đưa tọa độ vào `GET /pos/pickup-requests`: URL bị ghi vào nhật ký nginx.

### 3. API mới
`GET /api/v1/passenger/public/routes/{route_id}/buses?direction=OUT|BACK`, công khai như độ đông (tìm đường không cần đăng nhập). Đặt ở `pos_ops`, vì dữ liệu do module này ghi.
```json
{ "server_time": "…", "buses": [
  { "key": "k3f9a1", "lat": 10.80123, "lng": 106.71045, "stop_seq": 12, "source": "GPS", "updated_at": "…" } ] }
```
- `key`: mã băm có khóa từ mã chuyến, chỉ để app biết hai lần hỏi là cùng một xe; đổi theo từng chuyến.
- **App tự lọc** xe có `stop_seq <= trạm lên` và tự đếm số trạm từ danh sách trạm đã có. Nhờ vậy khách không phải gửi trạm lên hay vị trí của mình. Cùng quy tắc "chưa qua trạm" với báo xe đón (`pickup_service.py:221`).
- Tuổi dữ liệu = `server_time - updated_at` cộng thời gian trôi qua trên máy; không dùng giờ điện thoại để so với giờ server.
- Mã lỗi: `NOT_FOUND`, `VALIDATION_ERROR`, `RATE_LIMITED`.
- **Hỏi lại 10 giây một lần**, chỉ khi app mở và đúng màn. Không dùng SSE: dữ liệu 15 giây mới đổi, còn SSE giữ kết nối lâu trên backend một tiến trình và hay đứt trên mạng di động.
- **nginx:** `location` riêng, lưu đệm 3 giây, `proxy_cache_lock on`, khóa đệm chỉ gồm đường dẫn và `direction` (thêm tham số lạ không phá được đệm), `access_log off`. Vùng giới hạn riêng 30 lần/giây, dồn 60: nhiều khách 4G chung một IP, mức 10 lần/giây chung với API khác chỉ đủ khoảng 100 người.
- **Tải ước tính** (giả định 300 xe, 500 khách cùng xem): POS 20 lần ghi/giây; khách 50 lần/giây ở nginx, backend chỉ nhận tối đa một lần mỗi 3 giây cho mỗi tuyến và chiều.

### 4. Riêng tư và an toàn
- Không trả biển số, nhân viên, đơn vị, mã máy, mã chuyến, mã ca. Không có API công khai xem lại vị trí cũ.
- **Rủi ro lớn nhất: máy POS cầm tay.** Nhân viên quên kết thúc chuyến rồi mang máy về thì lộ chỗ ở. Server chỉ trả xe cách đường tuyến không quá 300 m; tuyến thiếu đường thì cách trạm gần nhất không quá 1,5 km. Ngoài mức đó thì ẩn hẳn, không lùi về vị trí theo trạm.
- **Rủi ro còn lại:** ai biết một nhân viên đang chạy tuyến nào vẫn đoán được người đó ở đâu trong giờ làm. Chấp nhận được vì xe buýt chạy công khai theo lịch, ; người dùng chọn không làm dòng báo cho nhân viên.
- **Gian lận hoàn tiền:** vị trí xe công khai giúp người giả GPS chọn đúng trạm xe vừa ghé. Mức mất không đổi (chênh bậc giá một lượt); chữ ký và kiểm vị trí giả vẫn giữ.
- Vị trí khách không gửi đi thêm lần nào.

### 5. Dữ liệu và tác động
**Cần một migration** (số kế tiếp sau head lúc làm; hiện là `0039`): bảng `trip_live_positions`, mỗi chuyến một dòng, ghi đè.

| Cột | Ghi chú |
|---|---|
| `trip_id` | Khóa chính, `REFERENCES trips(id) ON DELETE CASCADE` |
| `route_id`, `direction` | Chỉ mục để lọc |
| `stop_seq`, `seen_at` | Từ lần hỏi khách chờ hoặc lần gửi GPS; chỉ ghi khi đổi trạm hoặc quá 15 giây |
| `lat`, `lng`, `accuracy_m`, `fix_at` | Chỉ nhận lần đo mới hơn lần đang có |

- `tb_app` được đọc, thêm, sửa, xóa; `tb_report` **không** được đọc. Việc định kỳ xóa dòng cũ quá 10 phút.
- **Vì sao không dùng lại `vehicle_positions`:** ghi thêm mọi tuyến là khoảng 35 triệu dòng trong 35 ngày (300 xe, 14 giờ/ngày), là giữ lịch sử đi lại của nhân viên mà không ai dùng, và phép hoàn tiền tìm theo biển số có thể lẫn vị trí của chuyến đồng giá liền sau trên cùng xe.
- **Vì sao không giữ trong bộ nhớ backend:** không cần migration, nhưng mất khi khởi động lại và khó dựng nhiều xe để trình diễn.
- **exit-confirm:** không đổi. Tuyến theo số trạm vẫn ghi `vehicle_positions` như cũ, thêm bảng mới; tuyến đồng giá **chỉ** ghi bảng mới. Quyết định ở server theo cách tính giá của tuyến, không tin POS.
- **pickup-request:** không đổi luật, tham số hay dữ liệu trả. Chỉ ghi thêm một dòng khi POS hỏi; ghi lỗi thì POS vẫn phải nhận được danh sách khách chờ.

## Chia đợt
Mỗi đợt một đề bài riêng, kiểm xong mới sang đợt sau. Xong đợt 2 là khách đã thấy xe ở mọi tuyến.

### Đợt 0. Chốt và sửa docs (không code)
Đặc tả 8.29, `pickup-request`, `exit-confirm` (mục Nguồn vị trí xe), `scan-ticket`, `journey-planning`, `route-map-crowding`, `06-api/moc-4.md`, ERD và từ điển dữ liệu, `08-security`.

### Đợt 1. Backend và gateway (khó: high)
- **File:** migration mới; `pos_ops/application/live_position_service.py` (mới), `pickup_service.py`, `service.py` (`record_vehicle_position`), `domain/models.py`, `api/router.py`; đăng ký việc dọn ở `app/main.py`; `gateway/nginx.conf`; `packages/api-client` (kiểu, client, mock).
- **Nghiệm thu:**
  - Tuyến đồng giá, POS chỉ hỏi khách chờ: API trả xe ở đúng trạm, `source = STOP`.
  - Tuyến đồng giá gửi GPS: `source = GPS`, `vehicle_positions` **không** thêm dòng. Tuyến 150: cả hai bảng có dòng.
  - Không trả xe: chiều ngược lại, chuyến đã kết thúc, cũ quá 90 giây, cách đường tuyến quá 300 m.
  - Gửi GPS đảo thứ tự thì giữ lần đo mới nhất. Phản hồi không có trường nào ngoài danh sách ở mục 3.
  - Test cũ về báo xe đón, xác nhận xuống, đầu đọc cửa ra vẫn đạt mà không sửa kỳ vọng.
- **Kiểm:** `bash scripts/tb.sh test`, `bash scripts/check-config.sh`, test `db/`; gọi dồn cùng một tuyến và xem backend chỉ nhận một lần mỗi 3 giây.

### Đợt 2. App Hành khách (khó: high)
- **File:** `logic/buses.ts` và test (lọc, đếm trạm, tuổi, câu chữ), `features/routes/useRouteBuses.ts` (hỏi lại, dừng khi rời màn), `RoutesMap.tsx`, `logic/mapHtml.ts`, `logic/tourScript.ts`, `journey.tsx`, `guide.tsx`.
- **Bản đồ:** thêm prop `buses` và hàm `window.tbBuses(danh sách)` trong `mapHtml.ts`, không đặt trong `tourScript.ts` vì chi tiết tuyến không có hoạt ảnh. Giữ marker theo `key`: có rồi thì trượt tới chỗ mới khoảng 1,5 giây, xa quá 500 m hoặc máy giảm chuyển động thì nhảy thẳng. Mã hóa dữ liệu bằng `safeJsonForScript`.
- **Bẫy:** chỉ phát **một** tín hiệu sẵn sàng cho mọi bản đồ (thay `tour_ready`); phát hai lần thì hoạt ảnh chạy lại từ đầu. Không đưa `buses` vào phần phụ thuộc của `html`. Không tự đổi khung nhìn khi xe di chuyển.
- **Nghiệm thu:** 10 lần cập nhật liền, bản đồ không chớp và giữ mức phóng; xe qua trạm lên thì biến mất trong một lần hỏi; rời màn hoặc tắt màn hình thì ngừng gọi API; đủ bốn tình huống ở bảng mục 1; chữ to 1,3 không vỡ.

### Đợt 3. POS gửi GPS mọi tuyến (medium)
- **File:** `mobile/pos/src/lib/api.tsx`, `vehicleGps.ts` và test.
- **Nghiệm thu:** tuyến 43 gửi GPS mỗi 15 giây, có `stop_seq`; mất mạng thì bỏ; kết thúc chuyến thì ngừng và màn được tắt lại bình thường; đầu đọc cửa ra không đổi; APK POS cũ vẫn chạy (khách thấy xe theo trạm).

### Đợt 4. Phát lại đường tuyến và thử thật (medium)
- **File:** `scripts/replay-bus.py` (mới), chỉ chạy với môi trường dev.
- Đo pin và dung lượng mạng POS trong 1 giờ có và không gửi GPS; đi thử một chuyến ngoài đường.

## Thử không cần xe thật
1. **Một xe, đủ luồng:** hai máy ảo, một chạy POS mở ca tuyến 43, một chạy App Hành khách. Script lấy đường từ `GET /public/routes/{id}/shape`, chia đều theo tốc độ 18 km/h rồi mỗi giây chạy `adb -s <máy POS> emu geo fix <kinh độ> <vĩ độ>` (**kinh độ trước**).
2. **Nhiều xe:** chế độ thứ hai của script ghi thẳng `trip_live_positions` cho các chuyến đang mở ở database dev, để xem mật độ và trình diễn.
3. **Lỗi:** tắt mạng POS (xe mờ rồi mất), dời GPS cách tuyến 2 km (ẩn), chạy ngược chiều, kết thúc chuyến.
