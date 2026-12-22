# Online-First, Offline Fallback

Trạng thái: đã chốt (2026-12-16); đổi sang mô hình "Ghi nhận khi offline" (2026-12-20). Tóm tắt nằm ở [đặc tả – mục 2 (F1, F2), 6, 8](../00-dac-ta-tong-quan.md); file này là chi tiết.

## Nguyên tắc
- **Online là đường chính.** Có mạng thì server quyết định: tính đủ 6 bước giá, trừ ví ngay; kết quả là kết quả cuối.
- **Offline chỉ là dự phòng, và là ghi nhận.** POS chỉ kiểm vé/thẻ là thật và không bị chặn, ghi lại; có mạng thì server tính giá và trừ tiền.
- **Server là nguồn sự thật.** Thẻ NFC chỉ mang mã định danh, không giữ số dư; dữ liệu trên POS chỉ là bản cache.
- **Vì sao chấp nhận được:** TP.HCM phủ 4G gần hết, mất mạng chủ yếu do sự cố server/gateway, máy POS hết dung lượng di động hoặc vài đoạn hầm, nên hiếm. Mọi thẻ và QR đều gắn tài khoản có số điện thoại/eKYC, nên lượt offline luôn tính được cho một người và đòi nợ được.

## Kiến trúc theo từng tầng
| Tầng quyết định | Chọn |
|---|---|
| Tầng vật lý | N-Tier Client–Server: 3-Tier (Presentation / Application / Data) + nginx API Gateway |
| Backend | Modular Monolith, mỗi module Clean Architecture |
| Giao tiếp client–server | Một REST API chung, đường dẫn chia theo loại client, RBAC ở server |
| Client | Online-First, Offline Fallback (mức offline theo bảng dưới) |

## Mức offline của từng hệ thống con
| Hệ thống | Khi mất mạng |
|---|---|
| App Soát vé – POS | Ghi nhận: kiểm chữ ký QR, blacklist, anti-passback, ghi hàng đợi, đồng bộ sau; không tính giá (trừ giá vé lẻ niêm yết). Mở ca cần mạng (lấy phân công, [đặc tả 8.13](../00-dac-ta-tong-quan.md)) |
| Đầu đọc cửa ra | Ghi nhận lượt quẹt xuống vào hàng đợi; không tính hoàn chênh, không bao giờ chặn khách |
| App Hành khách | Một phần: vẫn hiện QR động tự ký; xem tuyến, trạm, bảng giá, lịch sử đã cache (ghi "cập nhật lúc …"); xác nhận xuống xe được ký tại chỗ và gửi sau ([exit-confirm](../04-functions/exit-confirm.md)); không nạp tiền, không mua vé |
| App Quầy | Không: khóa thao tác dính tới tiền, chỉ hiện thông báo và tra cứu đã tải |
| App Nhân viên | Không: chỉ xem lịch đã tải |
| Web Admin | Không |

## Chuyển chế độ trên POS
- **Ngân sách < 1 giây/khách:** đọc QR/NFC + kiểm chữ ký ~100 ms, chờ server tối đa **700 ms**, hiện Xanh/Đỏ + âm thanh ~100 ms, dư ~100 ms. Timeout 2 giây không đặt trên đường khách chờ, vì N khách đầu mỗi lần mất mạng sẽ chờ 2 giây dù chọn N nào.
- **Gọi online và kiểm offline song song:** server trả lời trong 700 ms thì dùng kết quả server; quá 700 ms thì hiện ngay kết quả offline. Request vẫn chạy ngầm tới **timeout 2 giây**; hết hạn chưa có trả lời thì lượt đó vào "chờ xác nhận" (xem ý UUIDv7 dưới).
- **Circuit Breaker:** một lỗi = quá 700 ms, lỗi mạng hoặc HTTP 5xx. **3 lỗi liên tiếp** thì chuyển hẳn sang Offline, các lượt sau không gọi server. Hệ điều hành báo mất kết nối thì mở cầu dao ngay, không đếm.
  - Lý do N = 3: N = 1 thì rớt một gói đã sang offline, dồn lượt chờ tính sau và tăng rủi ro ghi nợ; N lớn thì gọi server vô ích khi đã mất sóng. Nhờ hạn 700 ms, 3 lỗi này không làm khách chậm.
- **Quay lại Online:** health check endpoint nhẹ mỗi **10 giây**; **2 lần liên tiếp** trả lời < 300 ms thì đóng cầu dao (tránh lật Online/Offline khi sóng chập chờn). Màn hình luôn hiện Online/Offline.
- Các giá trị 700 ms, 2 giây, N = 3, 10 giây, 300 ms là mặc định ban đầu, chỉnh lại khi đo thực tế trên POS.
- **ID lượt quét do POS tự sinh (UUIDv7), kể cả khi online.** Gửi rồi bị timeout thì lượt đó ở trạng thái "chờ xác nhận" và được gửi lại với cùng ID; server không trừ hai lần.

## Đồng bộ
**Xuống (server → POS), dữ liệu tham chiếu:** blacklist, khóa công khai server, danh sách thu hồi chứng chỉ thiết bị, giá vé lẻ của tuyến, mốc tuổi và chính sách nhóm miễn phí/đồng giá ([age-verification](../04-functions/age-verification.md)), danh sách trạm của tuyến theo từng chiều (`RouteStops`, cho sơ đồ lộ trình), chuyến dự kiến của ca (`PlannedTrips`, cho màn Lịch trình chuyến). Đầu đọc cửa ra tải: khóa công khai server, danh sách thu hồi, lịch phân công của xe trong ngày và danh sách trạm các tuyến trong lịch (không tải blacklist vì không chặn khách). Tải đủ khi mở ca (đầu đọc: khi có mạng ở bãi); trong ca có mạng thì tải ngầm phần thay đổi theo số phiên bản. Blacklist được ưu tiên đẩy trước.

**Lên (POS → server), sự kiện chỉ thêm:**
- Hàng đợi chỉ chứa lượt offline và lượt "chờ xác nhận".
- Mỗi sự kiện có số thứ tự tăng theo máy và HMAC của sự kiện trước (chuỗi băm): xóa bớt log là server phát hiện.
- Lệch giờ: lúc mở ca POS ghi độ lệch so với giờ server, dùng để chỉnh timestamp (anti-passback, cửa sổ chuyển tuyến dựa vào giờ). Đầu đọc cửa ra không có ca nên ghi lại độ lệch mỗi lần có mạng; ghép lượt lên/xuống cũng dựa vào giờ này.
- Có vạch sóng là đẩy từng lượt lên ngay, không chờ mạng ổn định.

**Server xử lý:** tính đủ 6 bước như lượt online, trừ ví; thiếu tiền thì ghi nợ và đưa vào blacklist lý do nợ; bản ghi gốc không sửa. Lượt quẹt xuống (đầu đọc cửa ra) có chuỗi băm riêng của đầu đọc; server ghép với lượt lên rồi ghi bút toán hoàn chênh ([fare-calculation](../04-functions/fare-calculation.md)). Lượt xuống về trước lượt lên (máy cầm tay chưa đồng bộ) thì chờ, ghép khi lượt lên tới.

## Ghi nhận khi offline
- **POS offline cho Xanh ("Đã ghi nhận")** khi: QR có chữ ký thiết bị hợp lệ (chứng chỉ do server ký, không bị thu hồi, timestamp trong 90 giây) hoặc đọc được mã thẻ NFC (không kiểm được thẻ đã đăng ký hay chưa, vì POS không tải danh sách thẻ); không có trong blacklist; chưa quẹt trong chuyến này. POS không biết số dư, không tính giá.
- **Khi đồng bộ:** server tính giá, trừ ví. Thiếu tiền → ghi nợ, blacklist lý do nợ, Đỏ mọi nơi đến khi trả ([đặc tả 8.12](../00-dac-ta-tong-quan.md)).
- **Chữ ký QR vẫn bắt buộc:** QR chỉ ghi số tài khoản thì ai cũng tạo được QR mang tài khoản người khác; danh tính chỉ có nghĩa khi QR được ký bằng khóa trong máy chủ tài khoản.
- **Rủi ro chấp nhận:**
  - Thẻ NFC chưa đăng ký vẫn đi được khi mất mạng; server không trừ được ai nên ghi thất thu.
  - Tài khoản chỉ cần số điện thoại, nên có người tạo số khác để bỏ nợ.
  - Khách hết tiền (kể cả 0đ) vẫn đi được trong lúc mất mạng, sau đó bị ghi nợ. Không tải số dư xuống POS (lộ thông tin, dữ liệu cũ).
  - QR chụp màn hình dùng trên xe khác trong 90 giây: cả hai lượt đều trừ vào chủ tài khoản; server đánh dấu nghi vấn.
  - Thẻ bị sao chép: lượt của thẻ giả trừ vào chủ thẻ; server phát hiện khi một thẻ quẹt trên hai xe quá gần nhau về thời gian, khóa thẻ, hoàn tiền cho chủ thẻ sau điều tra.
  - Thất thu thật chỉ còn khi tài khoản bị ghi nợ rồi bỏ; thiệt hại giới hạn bởi số lượt đi trong lúc mất mạng.

## Vé lẻ giấy
- Chỉ bán trên xe bằng POS ([đặc tả 8.8](../00-dac-ta-tong-quan.md)): bán và ghi lượt cùng lúc, biên lai không soát lại được, nên không có rủi ro vé photo khi offline.
- Offline: lượt bán là sự kiện `CASH` trong hàng đợi và chuỗi băm như lượt quét.

## Thẻ NFC
- Thẻ là **mã định danh** của tài khoản (Account-Based Ticketing): POS chỉ đọc mã thẻ, không đọc/ghi số dư, ưu đãi hay vé kỳ trên chip. Mọi thông tin nằm ở server.
- **Demo:** nút giả lập chạm thẻ; code đọc thẻ thật chưa kiểm thử vì chưa có thiết bị ([đặc tả 8.4](../00-dac-ta-tong-quan.md)).
- **Triển khai thật:** MIFARE DESFire EV3 (xác thực AES với khóa nằm trong chip, không sao chép được). MIFARE Classic bị bẻ khóa Crypto1, đọc và sao chép được, nên không dùng khi triển khai.

## Phương án đã cân nhắc và không chọn
| Phương án | Lý do không chọn |
|---|---|
| Offline-First cho POS (mọi lượt ghi cục bộ trước) | Trái nguyên tắc online là chính |
| Edge server trên xe/bến (kiểu pretixSCAN Proxy) | Thêm phần cứng và một tầng; ghi là hướng mở rộng |
| Thư viện đồng bộ / CRDT (CouchDB, PowerSync...) | Dữ liệu lên chỉ thêm, ít xung đột; che mất phần chống gian lận là điểm nhấn |
| MQTT đẩy blacklist | Thêm broker; ghi là hướng mở rộng |
| Điện thoại khách tự trừ tiền khi POS offline | QR một chiều nên điện thoại không biết đã bị quét; không tin được máy khách (tắt mạng, sửa app) |
| Chỉ chứng nhận "số dư ≥ X" trong QR | Chỉ chứng minh có tiền, không khóa tiền; dùng được cho nhiều lượt |
| Vé offline giữ tiền trước cho QR (K = 2 vé ký số, hạn 24 giờ; từng chốt 2026-12-16) | Chống thất thu khi offline tốt, nhưng phức tạp (5 trạng thái vé, giữ tiền "vô hình") so với tần suất mất mạng thấp ở TP.HCM; QR đã gắn danh tính nên ghi nợ là đủ |
| Số dư trên chip NFC + con dấu "lần online gần nhất" hạn 72 giờ (POS offline trừ và ghi chip) | Cần ghi chip mỗi lượt, khóa ký trên POS, chống ghi lại ảnh chụp chip MIFARE; dư thừa khi thẻ đã gắn danh tính |
| Giới hạn N lượt offline liên tiếp trên chip (cố định hoặc theo số dư) | Ghi lại ảnh chụp chip MIFARE Classic làm bộ đếm quay về 0, không chặn được |
| Tải danh sách tài khoản số dư thấp xuống POS | Lộ thông tin tài chính khách xuống máy trên xe; dữ liệu cũ vài giờ; không cần khi đã ghi nợ được |
| Quầy bán vé lẻ QR tĩnh do server ký (hạn 3 giờ) | Vé photo dùng được trên nhiều xe cùng offline, không có tài khoản để ghi nợ |

## Còn mở
- TODO: đo tốc độ quét QR khoảng 200 byte trên máy POS demo (định dạng: [dynamic-qr](../04-functions/dynamic-qr.md)).
