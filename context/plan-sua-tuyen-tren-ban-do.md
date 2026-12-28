# Kế hoạch sửa tuyến và trạm trên bản đồ
Ngày: 2026-12-27 · Gói: P06, P10 (kèm P04, P05, P07) · Người dùng đã duyệt hướng: soạn trạm và đường trên bản đồ, đổi hẳn hoặc đổi tạm, thêm tuyến mới.

**Chỉ bắt đầu khi [plan tách Quản lý Trung tâm](plan-tach-quan-ly-trung-tam.md) đã xong.** Làm lần lượt từng giai đoạn, mỗi giai đoạn kiểm xong mới sang giai đoạn sau.

Nguồn: [change-approval](../docs/04-functions/change-approval.md) (loại `ROUTE`), [route-map-crowding](../docs/04-functions/route-map-crowding.md), [fare-calculation](../docs/04-functions/fare-calculation.md), [journey-planning](../docs/04-functions/journey-planning.md).
Tham khảo: [Transit Data Manager](https://mtc-datatools.readthedocs.io/en/latest/user/editor/patterns/) (đường sinh từ danh sách trạm, kéo điểm để sửa), [Swiftly](https://www.goswift.ly/blog/introducing-detours-in-service-adjustments-and-maps-in-onboard-app) (vẽ đường tránh, tự tìm trạm bị đóng), [tuyến 68, 72 đổi tạm 14/9 đến 3/10/2024](https://plo.vn/tphcm-dieu-chinh-lo-trinh-1-so-tuyen-xe-buyt-post810658.html), [OSRM API](https://project-osrm.org/docs/v5.24.0/api/).

## Hiện trạng (đọc code, chưa chạy thử)
- `route_stops`, `route_shapes` đã có `valid_from`, `valid_to`. `stops` không có phiên bản. `tb_app` mới được đọc `route_shapes`.
- Duyệt yêu cầu `ROUTE` chỉ ghi tên, nhóm giá, cách tính, cách xác nhận xuống. Tuyến mới tạo ra không có trạm, không có đường.
- `data/processed/walk_hcm.osm.pbf` giữ mọi đường `highway` và quan hệ cấm rẽ, nên dựng được dữ liệu cho xe chạy. Hiện chỉ dựng hồ sơ đi bộ.
- Web Admin chưa có bản đồ; app Hành khách dùng Leaflet.

## Giới hạn
- Không commit, push, stash, reset, đổi nhánh. Không ghi dấu vết công cụ AI vào code hay tài liệu. Giữ nguyên thay đổi chưa commit.
- Thư viện: chỉ thêm `leaflet` và `@types/leaflet` cho Web Admin (đúng tech stack trong docs). Tự viết phần kéo điểm, không thêm plugin vẽ.
- Không sửa: `context/INDEX.md`, `context/PACKAGES.md`, `context/handoffs/README.md`, `docs/*.pdf`, `packages/tokens`.
- Không gọi dịch vụ tìm đường bên ngoài. Backend và mock cùng hành vi, cùng mã lỗi; mã lỗi mới có câu tiếng Việt.
- **Không làm:** đổi lộ trình có hiệu lực ngay trong ngày, tối ưu tuyến tự động, nhập/xuất GTFS, sửa bản đồ đường của OpenStreetMap.

## Quy tắc chung
1. **Mỗi chiều là một bản riêng** gồm danh sách trạm theo thứ tự và một đường. Trạm và đường luôn đổi cùng nhau, cùng ngày hiệu lực.
2. **Không sửa bản đã có hiệu lực.** Đổi là đóng bản cũ (`valid_to`), thêm bản mới. Lịch sử vẫn đọc bản cũ.
3. **Không sửa vị trí hay tên trạm tại chỗ.** Dời hoặc đổi tên là tạo trạm mới thay trạm cũ từ ngày hiệu lực, vì sửa tại chỗ làm sai lịch sử của mọi tuyến dùng chung.
4. **Một chuyến dùng một bản trạm:** bản có hiệu lực vào ngày (giờ Việt Nam) chuyến **bắt đầu**, kể cả khi chạy qua nửa đêm. POS, tính bậc số trạm, xác nhận xuống và lịch sử cùng dùng quy tắc này. Bảng giá vẫn lấy theo thời điểm lượt đi như docs.
5. Khai thác soạn, Admin duyệt, ngày hiệu lực sau hôm nay. Vé và khách hàng, Quản lý đơn vị, IT gọi API soạn thì 403.

## Giai đoạn 0. Sửa chỗ đọc trạm không xét ngày (bắt buộc làm trước)
| Chỗ | Lỗi khi tuyến có hai bản trạm |
|---|---|
| `pos_ops/infrastructure/repository.py` khoảng dòng 1092 (dữ liệu tuyến gửi POS) | POS nhận trạm của **cả hai bản**, trùng số thứ tự |
| Cùng file, khoảng dòng 1286, 1330 (lịch sử chuyến của khách) | Chuyến cũ có thể hiện sai tên trạm |
| Cùng file, khoảng dòng 1753 (bằng chứng lượt nghi vấn) | Như trên |
| `route_crowding/infrastructure/repository.py` khoảng dòng 28, 136 | Dùng `CURRENT_DATE` của database; phải là ngày Việt Nam |

- Viết một chỗ dùng chung để lấy trạm theo ngày của chuyến; các câu truy vấn trạm khác chuyển sang dùng nó. Rà lại đầu đọc cửa ra và khách báo xe đón.
- Test: một tuyến có hai bản trạm khác nhau. POS chỉ nhận một bản, chuyến cũ giữ tên cũ, chuyến qua nửa đêm không đổi trạm giữa chừng.

## Giai đoạn 1. Đổi trạm và đường của tuyến đang có
### 1A. Tự vẽ đường theo phố
- `routing/Dockerfile`: dựng thêm bộ dữ liệu ô tô (`car.lua`) từ cùng file `.pbf`, để trong **cùng image** với bộ đi bộ. Compose thêm dịch vụ `osrm-road` chạy cùng image, khác lệnh; không cần kho image mới trên AWS. Đo lại dung lượng image và RAM, ghi vào `docker.md`.
- `POST /api/v1/admin/route-paths/draw` (`CENTER_OPS`): nhận các điểm (trạm, điểm ép) và kiểu nối từng đoạn (`STREET`, `STRAIGHT`); trả từng đoạn, độ dài, thời gian ước tính.
- Gọi OSRM với `continue_straight=true`, ưu tiên ghé sát lề (`approaches=curb`). Nếu ghé sát lề làm đường dài bất thường thì trả cả hai để người soạn chọn.
- OSRM không biết đường ưu tiên xe buýt, nên luôn cho kéo điểm ép hoặc nối thẳng. OSRM hỏng: 503 `ROUTING_UNAVAILABLE`, màn hình vẫn soạn được bằng nối thẳng và nói rõ lý do.

### 1B. Màn soạn (`/center/routes/:id/edit`)
```
Tuyến 150   [Chiều đi] [Chiều về]                    [Hoàn tác] [Lưu nháp] [Xem và gửi duyệt]
Trạm (24)                       |  Bản đồ
 1  Bến xe Chợ Lớn        ⋮     |   đường cũ: xám nét đứt · đường mới: xanh đậm
 2  Hồng Bàng   +thêm     ⋮     |   trạm giữ: chấm trắng · thêm: dấu + · bỏ: dấu ×
 3  (bỏ) An Đông          ⋮     |   kéo điểm trên đường để ép qua phố khác
 [Thêm trạm]                    |
Kiểm tra: 1 lỗi · 2 cảnh báo    |  Dài 21,4 km (+0,8) · 24 trạm (−1, +1)
```
- Trạm: tìm theo tên, bấm trên bản đồ, chèn vào giữa, bỏ, đổi thứ tự. Tạo trạm mới bằng cách chấm trên bản đồ; gần 30 m đã có trạm thì gợi ý dùng trạm đó.
- Đường: thêm, bỏ trạm thì chỉ vẽ lại hai đoạn kề. Đoạn đã kéo tay được giữ, trừ khi đầu đoạn đổi.
- "Chép từ chiều đi" đảo thứ tự làm bản nháp chiều về, kèm nhắc: trạm hai chiều thường ở hai bên đường.
- Bản đồ không phải cách duy nhất: danh sách làm được mọi việc với trạm bằng bàn phím (nút lên, xuống, chèn, bỏ). Khác biệt có chữ hoặc ký hiệu, không chỉ màu; không dùng bộ Xanh, Đỏ, Vàng của kết quả quét vé.
- Dưới 900 px: chỉ xem, ghi "Mở trên máy tính để soạn".
- Rời trang khi chưa lưu thì hỏi lại. Nền bản đồ dùng cùng nguồn với app Hành khách, ghi nguồn OpenStreetMap; nền không tải được thì trạm và đường vẫn hiện.

### 1C. Kiểm trước khi gửi
`POST /api/v1/admin/route-paths/check` chạy lại toàn bộ ở server; lúc gửi và lúc duyệt cũng kiểm lại.

| Mức | Trường hợp |
|---|---|
| **Chặn** | Dưới 2 trạm; hai trạm liền nhau trùng nhau; một trạm lặp lại (trừ tuyến vòng: trạm đầu trùng trạm cuối); ngoài khu vực phục vụ; đường đứt; trạm cách đường quá 300 m hoặc làm đường đi lùi (theo `check_path` ở `data/etl/build_route_shapes.py`); đường quá 5.000 điểm |
| **Cảnh báo, ghi lý do mới gửi** | Trạm cách đường 50 đến 300 m; hai trạm cách nhau dưới 100 m hoặc trên 3 km; có đoạn nối thẳng; độ dài đổi quá 20% |
| **Cho biết** | Ảnh hưởng giá, lịch chạy, ca đã phân, tuyến khác dùng cùng trạm |

- **Ảnh hưởng giá** (tuyến `STOP_COUNT`): so mọi cặp trạm lên, xuống còn giữ ở cả hai bản; nêu số cặp đổi giá, cặp tăng nhiều nhất, và giá vé lẻ niêm yết có đổi không. Tuyến đồng giá thì ghi "Không đổi giá".
- **Lịch chạy:** thời gian ước tính lệch quá 15% so với thời gian một chuyến trong lịch thì nhắc soạn lại lịch; không tự sửa.

### 1D. Yêu cầu và duyệt
- `ROUTE`, `target_key = route_path:{route_id}`. `after`: từng chiều có đổi gồm `stops` (mã trạm có sẵn, hoặc trạm mới với tên và tọa độ), `path`, các đoạn nối thẳng, lý do cảnh báo. Trạm mới chỉ được tạo khi duyệt.
- Dùng lại luồng có sẵn: nháp, một yêu cầu chờ mỗi mục, `SOURCE_CHANGED`, `SCHEDULED_CHANGE_EXISTS`, người soạn không tự duyệt. Đổi giá hay tên tuyến vẫn là yêu cầu `route:{id}` riêng.
- Màn duyệt của Admin: bản đồ cũ và mới chồng nhau (chỉ xem), danh sách trạm thêm, bỏ, đổi thứ tự, ảnh hưởng giá, cảnh báo kèm lý do.
- Duyệt chạy trong một giao dịch: khóa tuyến, tạo trạm mới, đóng bản cũ ở ngày trước hiệu lực, thêm bản mới cho `route_stops` và `route_shapes`. Lỗi giữa chừng thì không ghi gì.
- Migration (số kế tiếp): cấp `INSERT`, `UPDATE` trên `route_shapes` cho `tb_app`, không cấp `DELETE`. Không cần bảng mới.

### 1E. Báo cho người liên quan
- Khách và nhân viên theo quy tắc `ROUTE` có sẵn ở `change-approval`; nội dung nêu tên trạm bỏ, trạm thêm (tối đa 3, còn lại ghi số).
- Đơn vị đang khai thác: một dòng trong "Cần xử lý" từ lúc duyệt tới ngày hiệu lực.
- App Hành khách và POS tự lấy bản mới qua cơ chế phiên bản có sẵn; POS chỉ đổi trạm khi bắt đầu chuyến mới.

## Giai đoạn 2. Đổi tạm và thay trạm dùng chung
### 2A. Đổi tạm (thi công, sự kiện)
- Thêm lựa chọn "Đổi tạm đến hết ngày" (`temporary_until`). Duyệt thì ghi ba khoảng: bản cũ tới trước ngày bắt đầu, bản tạm, rồi bản cũ trở lại từ ngày sau khi hết hạn. Hết hạn tự về, không cần ai bấm.
- Đang có bản tạm hoặc bản đã lên lịch chồng khoảng ngày thì không gửi được.
- **Gia hạn, kết thúc sớm:** yêu cầu mới trỏ tới yêu cầu gốc, chỉ đổi ngày kết thúc, từ hôm nay trở đi. Admin duyệt.
- Báo khách khi duyệt, khi bắt đầu và khi trở lại lộ trình cũ. App Hành khách ghi "Lộ trình tạm đến 03/10".
- Trang "Hôm nay" của Khai thác nhắc khi bản tạm còn 3 ngày.

### 2B. Thay trạm ở nhiều tuyến
- `ROUTE`, `target_key = stop_replace:{stop_id}`: trạm mới (tên, vị trí) và danh sách tuyến, mặc định chọn hết. Dùng khi dời trạm, đổi tên.
- Màn soạn nêu mọi tuyến bị ảnh hưởng và kiểm đường từng tuyến; tuyến nào lệch đường thì phải soạn riêng.
- Tính là đụng mục với mọi yêu cầu `route_path` của các tuyến đó.

## Giai đoạn 3. Thêm tuyến mới
- "Thêm tuyến" mở cùng màn soạn với bản đồ trống; thêm số hiệu, tên, nhóm giá, cách tính, cách xác nhận xuống. Dùng `route:new:{mã}` có sẵn, `after` thêm phần trạm và đường. Bắt buộc có ít nhất một chiều; chỉ một chiều thì phải xác nhận là tuyến vòng.
- Tách bước "Duyệt" và "Chạy được". Trang tuyến hiện bảng **Sẵn sàng khai thác**:

| Điều kiện | Làm ở đâu |
|---|---|
| Có trạm và đường | Màn soạn |
| Có giá hiệu lực | Giá và chính sách |
| Có đơn vị khai thác | Đơn vị vận tải, hợp đồng mới |
| Có lịch chạy | Lịch chạy |

- Tuyến thiếu trạm hoặc đơn vị khai thác, hoặc chưa tới ngày hiệu lực, thì **không** hiện trên app Hành khách, không vào gợi ý đường đi. Thiếu lịch thì đơn vị chưa sinh ca được.
- Tuyến thiếu điều kiện khi còn 7 ngày tới hiệu lực thì hiện ở "Hôm nay" của Khai thác.

## Mock
Đủ trạm, đường cho 3 tuyến mẫu; `draw` trả đường giả có nhiều điểm (không chỉ nối thẳng). Có sẵn: một yêu cầu đổi trạm chờ duyệt, một bản tạm sắp hết hạn, một tuyến mới thiếu đơn vị khai thác. Duyệt làm đổi dữ liệu thật trong mock.

## Docs sửa cùng đợt
- Tạo `docs/04-functions/route-editing.md`: quy tắc chung, luồng, mức chặn và cảnh báo. File khác chỉ dẫn link tới.
- `change-approval` (mục `route_path`, `stop_replace`, đổi tạm; bỏ ghi chú "chưa làm"), `route-map-crowding`, `journey-planning`, `scan-ticket` (quy tắc trạm theo ngày bắt đầu chuyến), `docs/06-api/moc-2-3.md`, ERD, `docs/09-deployment/docker.md`, `aws.md`.

## Kiểm
- **Giai đoạn 0:** xem test ở trên; chạy lại toàn bộ test giá, quét vé, xác nhận xuống.
- **Giai đoạn 1:** trước ngày hiệu lực mọi nơi dùng bản cũ, đúng ngày thì app, POS, tính giá, gợi ý đường cùng đổi. Tuyến 24 trạm bỏ 1 trạm: số cặp đổi giá trên màn duyệt khớp với giá server tính thật. Hai người duyệt cùng lúc chỉ ghi một bản. Lỗi giữa chừng không để lại trạm mồ côi.
- **Giai đoạn 2:** đổi tạm 3 ngày: ngày thứ 4 tự về bản cũ; gia hạn, kết thúc sớm không tạo khoảng trống hay chồng ngày.
- **Giai đoạn 3:** đi hết từ tuyến trống tới lúc đơn vị sinh được ca; thiếu từng điều kiện thì khách không thấy tuyến.
- **Bản đồ:** kéo thử trên ít nhất 5 đoạn khó ở TP.HCM (đường một chiều, vòng xoay, quay đầu, cầu vượt, vào bến xe). Tắt `osrm-road` vẫn soạn được. Thử thao tác bằng bàn phím.
- `npm run typecheck`, `npm run lint`, test `web/admin`, `packages/api-client`, `mobile/pos`, `mobile/passenger`, backend trên `db_test`, `bash scripts/check-config.sh`.
- Mỗi giai đoạn một handoff theo mẫu, ghi rõ mục chưa làm, test chưa chạy.
