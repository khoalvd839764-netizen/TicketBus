# Soát vé trên POS (`scan-ticket`)

Tính năng: F1, F2, F4 · Gói: P05, P08 · Trạng thái: đặc tả đã viết (2026-12-20); thêm sơ đồ lộ trình và đầu đọc cửa ra (2026-12-21).

Quy tắc chuyển Online/Offline, ghi nhận khi offline, thẻ NFC: [online-offline.md](../00-architecture/online-offline.md). File này chỉ mô tả luồng trên POS và đầu đọc cửa ra.

## Điều kiện trước
- Ca `CREW` đang mở trên máy POS cầm tay đã đăng ký, có tuyến và xe lấy từ phân công ([đặc tả 8.13](../00-dac-ta-tong-quan.md)).
- Đã tải dữ liệu tham chiếu khi mở ca; blacklist không cũ quá 24 giờ ([requirements](../02-requirements/README.md)).
- Có chuyến đang chạy (tiếp viên đã bấm "Bắt đầu chuyến"); quên bấm thì POS tự mở chuyến mới sau 3 giờ ([đặc tả 8.10](../00-dac-ta-tong-quan.md)).

## Đầu vào
| Loại | Dữ liệu đọc được |
|---|---|
| QR động (App Hành khách) | Chứng chỉ thiết bị, timestamp, chữ ký thiết bị (xem [dynamic-qr](dynamic-qr.md)) |
| Thẻ NFC | Mã thẻ (chỉ là mã định danh tài khoản) |
| QR CCCD | Số CCCD (băm ngay), năm sinh |
| QR in của trẻ em | Mã vé trẻ, phiên bản, hạn, chữ ký server ([age-verification](age-verification.md)) |
| Nút "Thêm trẻ em" | Số trẻ đi cùng người vừa quét |
| Nút "Bán vé lẻ" | Tiếp viên xác nhận đã thu tiền mặt |
| Nút "Lượt thủ công" | Lý do miễn vé (vd trẻ dưới 6 tuổi) |

## Đầu ra
- Màn hình **Xanh** (cho lên), **Đỏ** (từ chối, kèm lý do ngắn) hoặc **Vàng** ("Đã quẹt" trong chuyến này, không trừ tiền) + âm thanh riêng cho từng màu.
- Một sự kiện `ScanLogs`: ID UUIDv7 do POS sinh, `method`, `tap = ON`, `trip_id`, `lat/lng`, `stop_seq` + `stop_source`, `fare_charged`, `fare_rule_applied`, chế độ (online / offline / chờ xác nhận).
- Tuyến theo số trạm: Xanh online hiện "Thu tối đa X đ" kèm hướng dẫn theo cách xác nhận xuống đang bật ([exit-confirm](exit-confirm.md)): "Xuống xe bấm nút trên app" hoặc "Quẹt ở cửa sau khi xuống"; tắt hết thì không hướng dẫn.

## Luồng chính
1. Đọc mã/thẻ, nhận dạng loại.
2. **Kiểm cục bộ** (vài chục ms, chạy cả khi online): chữ ký, blacklist, hạn, anti-passback trong chuyến hiện tại.
   - Trùng trong chuyến → Vàng, dừng.
   - Sai chữ ký / có trong blacklist / hết hạn → Đỏ, dừng (không cần hỏi server).
3. **Song song**: nếu cầu dao đang đóng (Online), gửi lượt lên server với UUIDv7; server tính đủ 6 bước và trừ ví ([fare-calculation](fare-calculation.md)).
4. Server trả lời trong 700 ms → hiện kết quả server. Quá 700 ms → hiện kết quả offline tính ở bước 5; request chạy ngầm tới 2 giây, hết hạn thì lượt vào "chờ xác nhận".
5. **Quyết định offline** theo loại:
   - QR có chữ ký hợp lệ hoặc thẻ NFC (mã thẻ không trong blacklist) → Xanh "Đã ghi nhận". POS không biết số dư, vé kỳ hay ưu đãi; server tính khi đồng bộ.
   - QR in của trẻ em: chữ ký hợp lệ, còn hạn, không trong blacklist → Xanh "TRẺ EM".
   - CCCD: chỉ dùng cho người từ 60 tuổi. Đủ tuổi → Xanh, ghi lượt ngay ([age-verification](age-verification.md)); không đủ → Đỏ "Dùng thẻ, QR hoặc mua vé lẻ".
6. Ghi sự kiện vào SQLite (kèm số thứ tự và HMAC chuỗi băm); lượt offline và "chờ xác nhận" vào hàng đợi đồng bộ ([offline-sync](offline-sync.md)).

**Bán vé lẻ:** POS hiện giá vé lẻ niêm yết của tuyến (không sửa được), mặc định 1 vé, tăng được số vé cho khách đi nhóm (khi số vé > 1 hiện hộp xác nhận số lượng và tổng tiền chống bấm nhầm) → tiếp viên thu tiền mặt, bấm "Đã thu" → mỗi vé ghi một `ScanLogs` `method = CASH` với `receipt_no` riêng và in một biên lai. Có thể chọn số tiền khách đưa để POS tính tiền thối; số này không lưu. Ghi rồi thì không sửa hay hủy trên POS. Không trả ra Xanh/Đỏ.

**Lượt thủ công:** chọn lý do chuẩn (vd trẻ dưới 6 tuổi, người cao tuổi xem VNeID, chuyển xe do sự cố) → ghi `MANUAL_FREE`, 0đ.

**Chuyển xe do sự cố:** khách của chuyến bị sự cố lên xe thay thế thì ghi `MANUAL_FREE`, lý do `VEHICLE_TRANSFER`, 0đ, không quét lại vé.
- Lượt này **không tính vào sản lượng** của báo cáo trợ giá, vì khách đã được đếm ở xe cũ; không tính vào tỷ lệ lượt thủ công bất thường.
- Phải có một chuyến sự cố cùng tuyến, cùng chiều trong 3 giờ trước đó; không có thì vẫn ghi nhưng đánh dấu nghi vấn.
- Khách xuống từ xe thay thế vẫn được hoàn chênh theo lượt lên ở xe cũ ([exit-confirm](exit-confirm.md)).

**Vị trí trạm ([đặc tả 8.15](../00-dac-ta-tong-quan.md)):**
- Bảng LED màn quét có dòng "Trạm kế · <tên> · còn N trạm"; bấm tên trạm mở màn Sơ đồ lộ trình.
- Vị trí theo GPS (trạm gần nhất theo chiều chạy), xin mức chính xác cao vì mức thường của Android không bật chip GPS. GPS chậm thì tiếp viên bấm "Đã đến ✓": tiến 1 trạm, hiện "Đã tới <trạm> · Hoàn tác" trong 5 giây, khóa nút 2 giây chống bấm đúp. Sau khi chỉnh tay (gồm cả "Hoàn tác"), GPS **vẫn chạy tiếp** nhưng thận trọng tới hết chuyến: chỉ tiến khi sai số không quá 50 m và xe ở trong 60 m của một trạm phía sau và gần trạm đó hơn trạm đang đứng ít nhất 15 m, xét 3 trạm kế (thêm một trạm mỗi phút không đổi) để không nhảy nhầm ở tuyến vòng (đổi 2026-12-26). Sơ đồ lộ trình có "Lùi 1 trạm" / "Tới trạm kế".
- Ở trạm cuối: ẩn "Đã đến", nhắc "Kết thúc chuyến" (không tự kết thúc). Nếu GPS thấy xe đã rời trạm cuối chạy ngược chiều mà chưa kết thúc chuyến thì bật cảnh báo nổi bật (banner + âm nhắc) để tiếp viên kết thúc chuyến ngay, không chờ mốc 3 giờ.
- Gửi vị trí xe lên server khi có mạng để đối chiếu khách xuống: [exit-confirm](exit-confirm.md) mục "So ba vị trí".
- Khách bấm xuống trên app thì POS kêu và hiện dải báo: [exit-confirm](exit-confirm.md) mục "Báo lên POS".
- Khách báo xe đón thì hiện số khách chờ ở trạm phía trước: [pickup-request](pickup-request.md).
- Đổi trạm không tạo lượt, không vào hàng đợi; trạm hiện tại chỉ được ghi vào `stop_seq` của các lượt quét sau đó (`stop_source = MANUAL` nếu trạm đang hiện là do chỉnh tay).

## Hướng dẫn đưa mã vào camera
Áp dụng cho QR trên POS và đầu đọc cửa ra (chốt 2026-12-22). Cần nhất ở đầu đọc, vì khách tự đưa mã, không có nhân viên hướng dẫn.

- **Mức cơ bản (bắt buộc):** khung ngắm cố định và một dòng chữ luôn hiện "Đưa mã QR hoặc CCCD vào khung" (khung B1). Không hẹn giờ, vì ở mức này máy không biết khách đã đưa mã vào hay chưa.
- **Mức đầy đủ (chỉ làm khi thư viện quét báo được vị trí mã chưa đọc được):** khung bám theo mã; thấy mã quá 0,8 giây mà chưa đọc được thì nhắc theo bảng dưới. Thư viện không hỗ trợ thì giữ mức cơ bản, không viết thêm phần native. Ngoại lệ (2026-12-24): vá thư viện camera để quét ở 1080p, `scripts/patch-vision-camera.mjs`. Camera sau phóng 2 lần và lấy nét vào giữa khung, vì QR trên CCCD chỉ khoảng 2 cm.

| Thấy gì | Câu nhắc |
|---|---|
| Mã quá nhỏ trong khung | "Đưa gần hơn" |
| Mã tràn khung hoặc bị cắt mép | "Đưa ra xa một chút" |
| Mã đủ lớn mà vẫn không đọc được | "Giữ yên, tăng độ sáng màn hình" |

- Không nhắc trước 0,8 giây để chữ không nhấp nháy với mọi khách; mỗi lúc chỉ một câu. Ngưỡng to, nhỏ và 0,8 giây chỉnh khi đo thật.
- **Khung bám mã đọc được (chốt 2026-12-23):** POS vẽ khung quanh mã vừa đọc được; không thấy khung nghĩa là máy chưa đọc được. Dùng màu xanh dương viền tối (trắng bị chìm vào nền mã), **không dùng Xanh lá, Đỏ, Vàng** (kể cả màu đồng của thương hiệu, vì gần giống Vàng), vì "đã thấy mã" chưa phải "vé hợp lệ".
- **Không trừ nhầm khách đứng cạnh (2026-12-23):** chỉ đọc mã vé nằm đè lên tâm khung ngắm (cho lệch thêm 10% khung), vì mã bên cạnh đang mờ thì thư viện không báo là có hai mã. QR trên CCCD không trừ tiền nên đọc ở mọi chỗ trong khung (2026-12-24). Đọc được từ hai mã khác nhau trong khung thì không nhận mã nào, nhắc "Chỉ đưa một mã vào khung"; mã lệch tâm thì nhắc "Đưa mã vào giữa khung".
- Không được làm chậm việc đọc mã; chỉ tiêu dưới 1 giây giữ nguyên.

## Đầu đọc cửa ra
Tùy chọn, trên xe chạy tuyến theo số trạm ([đặc tả 8.13, 8.20](../00-dac-ta-tong-quan.md)). Cùng app POS, chạy chế độ tự phục vụ theo `Devices.kind = EXIT_READER`: không đăng nhập, không ca, không bán vé, không lượt thủ công.

1. Bật xe → đầu đọc dùng lịch phân công của xe trong ngày để biết tuyến và chiều. Xe đang chạy tuyến đồng giá, hoặc tuyến đã tắt `READER` → màn nghỉ "Không cần quẹt xuống". Tắt giữa ngày thì đầu đọc còn nhận quẹt hết thời hạn ghép (`EXIT_MATCH_HOURS`), vì khách lên trước lúc tắt vẫn được hoàn; khách lên sau đó quẹt thì báo không cần quẹt.
2. Khách quẹt QR/thẻ → kiểm chữ ký QR (để biết tài khoản), anti-passback lượt xuống trong 10 phút (mặc định ban đầu, chỉnh khi đo) → ghi `ScanLogs` `tap = OFF`, `trip_id` rỗng, kèm `lat/lng`, `stop_seq`.
3. Online: server ghép với lượt lên, trả số trạm đã đi và tiền hoàn. Offline: vào hàng đợi, server ghép khi đồng bộ.

| Kết quả | Hiện |
|---|---|
| Ghép được (online) | Xanh "Đã ghi nhận xuống · <trạm> · Đi N trạm · Hoàn X đ" |
| Offline | Xanh "Đã ghi nhận xuống · hoàn chênh tính sau" |
| Không có lượt lên để ghép | Xám "Không tìm thấy lượt lên · không hoàn chênh" |
| Quẹt lại | Vàng "Đã quẹt xuống" |

Không bao giờ hiện Đỏ chặn khách xuống, kể cả tài khoản đang nợ (tiền hoàn trừ vào nợ). Chưa tải được lịch thì vẫn ghi lượt; server xác định tuyến theo ca của biển số tại thời điểm đó.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Server trả lời sau khi POS đã hiện kết quả offline | Lấy kết quả server làm kết quả cuối; lệch thì server ghi hoàn chênh/ghi nợ, không đổi màn hình đã hiện |
| Thiếu tiền khi online | Đỏ "Số dư không đủ" |
| Thẻ/tài khoản đang nợ | Đỏ "Đang nợ, vui lòng nạp tiền" (blacklist lý do nợ, [đặc tả 8.12](../00-dac-ta-tong-quan.md)), cả khi offline |
| Mã thẻ chưa đăng ký | Đỏ "Thẻ chưa đăng ký" (online); offline vẫn ghi nhận, server từ chối khi đồng bộ và ghi thất thu |
| Máy in hết giấy khi bán vé lẻ | Vẫn ghi lượt, POS hiện số vé để khách chụp; báo tiếp viên thay giấy, có nút in lại vé chưa in (không ghi thêm lượt) |
| Hàng đợi đầy 50.000 lượt | Không nhận lượt offline mới, báo tiếp viên; lượt online vẫn chạy |

## Tiêu chí nghiệm thu
- Từ lúc quét đến lúc hiện màu < 1 giây cho mọi loại, cả khi mạng chập chờn (đo trên máy demo).
- Tắt mạng giữa ca: POS tự sang Offline sau tối đa 3 lỗi, khách không phải chờ 2 giây.
- Mức đầy đủ: mã đọc được ngay thì không hiện câu nhắc nào; đưa mã quá xa thì nhắc sau khoảng 0,8 giây.
- Quẹt lại cùng thẻ trong chuyến → Vàng, không trừ tiền; sang chuyến mới → tính lượt.
- Gửi lại cùng UUIDv7 nhiều lần → server chỉ trừ một lần.
- Offline, tài khoản 0đ quẹt → Xanh; sau đồng bộ bị ghi nợ, lần quẹt sau bị Đỏ.
- Tuyến theo số trạm (bậc mặc định 6.000 / 10.000 / 15.000đ minh họa): lên trừ 15.000đ; quẹt xuống sau 7 trạm → hoàn 5.000đ; không quẹt xuống → giữ 15.000đ.
- Đầu đọc cửa ra offline: quẹt xuống vẫn Xanh; bật mạng thì hoàn chênh đúng, kể cả khi lượt xuống đồng bộ trước lượt lên.
- "Đã đến ✓" rồi "Hoàn tác" → trạm lùi đúng 1, dòng Trạm kế và sơ đồ lộ trình cùng cập nhật.
