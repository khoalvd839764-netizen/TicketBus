# Báo xe đón (`pickup-request`)

Tính năng: F12 (mở rộng) · Gói: P05, P07, P08 · Trạng thái: đã làm (2026-12-26), chưa thử ngoài đường.

Quyết định và lý do: [đặc tả 8.29](../00-dac-ta-tong-quan.md). API: [moc-4](../06-api/moc-4.md) mục 3. Chiều ngược lại (khách bấm xuống): [exit-confirm](exit-confirm.md).

## Đầu vào
- Phương án đã chọn ở [tìm đường](journey-planning.md), khách đang ở bước chờ xe, đã đăng nhập.
- GPS điện thoại: trong `PICKUP_RADIUS_M` quanh trạm lên, sai số không quá `EXIT_MAX_ACCURACY_M`, không phải vị trí giả lập.

## Đầu ra
- POS của xe sắp tới: "2 khách chờ · còn 3 trạm · Bến Thành". Không có tên, mã hay vị trí khách.
- App khách: xe nào đang thấy yêu cầu, còn mấy trạm.

## Luồng
1. Khách bấm "Báo xe tới đón tôi ở đây". Server ghi trạm lên của tuyến đã chọn và của **mọi tuyến khác đi thẳng được** từ trạm lên tới trạm xuống (cùng trạm, hoặc hai trạm cách nhau không quá 30 m; đúng chiều).
2. POS có mạng, đang trong chuyến, hỏi mỗi 5 giây kèm trạm đang ở. Server trả các trạm **chưa qua** có khách chờ, cách tối đa `PICKUP_SHOW_STOPS` trạm.
3. App khách hỏi mỗi 5 giây khi đang mở và hiện một trong ba tình trạng ở bảng dưới.
4. Khách quét vé lên xe thì yêu cầu tự gỡ ở mọi POS, app chuyển sang bước "trên xe".

**Biết xe chưa qua trạm:** dùng trạm hiện tại của POS (GPS hoặc chỉnh tay, [scan-ticket](scan-ticket.md) mục "Vị trí trạm"), không dùng `VehiclePositions`. Vì vậy chạy được ở tuyến đồng giá và xe không phải gửi thêm tọa độ.

| Tình trạng | App khách hiện |
|---|---|
| Có xe đang hiện yêu cầu | "Đã báo tới xe tuyến 19, còn 3 trạm" |
| Có xe chưa qua trạm nhưng còn xa | "Xe gần nhất (tuyến 19) còn 9 trạm" |
| Không xe nào hỏi server trong 20 giây | "Chưa xe nào nhận được" |

Luôn nhắc khách vẫn nên vẫy xe. Không báo số phút.

## Gỡ yêu cầu
| Khi | Lý do ghi |
|---|---|
| Lượt lên xe hợp lệ của tài khoản (QR hoặc thẻ NFC), kể cả lượt offline đồng bộ về sau | `BOARDED` |
| Khách bấm "Tôi đã lên xe", hoặc app thấy khách đang ngồi trên xe chạy | `BOARDED` |
| Khách bấm hủy, lùi bước, dừng dẫn đường | `CANCELLED` |
| App đang mở và thấy khách cách trạm quá 200 m ba lần đo liền | `LEFT_STOP` |
| Báo lại ở trạm khác | `REPLACED` |
| Quá `PICKUP_TTL_MIN` | `EXPIRED` |

Lượt offline cũ hơn lúc báo xe thì không gỡ yêu cầu đang mở.

## Chống lạm dụng
- Mỗi tài khoản một yêu cầu đang mở; tối đa `PICKUP_MAX_PER_HOUR` lần mỗi giờ.
- Tọa độ chỉ dùng để kiểm lúc bấm, không lưu. Yêu cầu giữ 35 ngày như vị trí xe.

Tham số ở `FarePolicies`:

| Tham số | Mặc định |
|---|---|
| `PICKUP_TTL_MIN` | 15 |
| `PICKUP_SHOW_STOPS` | 5 |
| `PICKUP_RADIUS_M` | 100 |
| `PICKUP_MAX_PER_HOUR` | 6 |

## Trên POS
- Một dòng dưới tên trạm kế ở màn quét, không che camera, không cần bấm, không kêu. Sơ đồ lộ trình ghi số khách chờ cạnh từng trạm.
- Mất mạng: không nhận được yêu cầu mới; quá 20 giây thì ẩn dòng này để không hiện khách đã lên xe khác.

## Rủi ro chấp nhận
- Xe quét offline thì server chưa biết khách đã lên: xe sau vẫn thấy yêu cầu cho tới khi app khách tự gỡ hoặc hết hạn.
- POS sai trạm (GPS kém, quên bấm "Đã đến") thì báo sai số trạm còn lại.
- Máy đã can thiệp để giả GPS vẫn báo khống được, trong giới hạn số lần.

## Tiêu chí nghiệm thu
- Tuyến đồng giá: xe còn 5 trạm thấy yêu cầu, còn 7 trạm chưa thấy, qua trạm rồi thì hết thấy; xe chiều ngược lại không thấy.
- Quét vé online hoặc offline đồng bộ sau: mọi POS hết thấy.
- Tắt mạng POS: trong 20 giây app khách thôi hiện "Đã báo tới xe".
- Bấm nhiều lần cùng lúc: POS đếm một khách.
