# Xác nhận xuống xe để hoàn chênh (`exit-confirm`)

Tính năng: F6 (mở rộng) · Gói: P04, P07, P10 · Trạng thái: đặc tả đã viết (2026-12-22); thêm báo lên POS và bấm từ trên xe (2026-12-24, đã làm).

Quyết định và lý do: [đặc tả 8.20](../00-dac-ta-tong-quan.md). Chỉ áp dụng cho tuyến theo số trạm và khách trả theo số trạm (không áp cho nhóm miễn phí, đồng giá). Cách tính tiền hoàn: [fare-calculation](fare-calculation.md). File này là nguồn chuẩn về cấu hình cách xuống và luồng trên App Hành khách; luồng ở đầu đọc: [scan-ticket](scan-ticket.md).

## Cấu hình
| Cách | Mã | Cần gì |
|---|---|---|
| Nút "Xuống xe" trên App Hành khách | `APP` | Điện thoại khách có GPS |
| Đầu đọc cửa ra | `READER` | Xe có đầu đọc; dùng được QR và thẻ NFC |

- Bật một cách, cả hai, hoặc tắt hết. Có giá trị mặc định toàn hệ thống, từng tuyến đặt riêng được (tuyến không đặt thì theo mặc định). Mặc định ban đầu: bật cả hai.
- Tắt hết: mọi lượt giữ giá bậc cao nhất; Web Admin cảnh báo trước khi gửi.
- Đổi cấu hình: Quản lý Trung tâm (Khai thác) soạn, Admin duyệt ([change-approval](change-approval.md)). Riêng **tắt khẩn cấp** (gian lận, lỗi) thì Quản lý Trung tâm (Khai thác) làm được ngay, có audit log; bật lại phải qua duyệt. Tắt ghi vào `Routes.exit_methods_suspended` nên có hiệu lực ngay, không chờ ngày hiệu lực của `RouteVersions`.
- Lượt đã lên xe theo cấu hình lúc lên; thay đổi chỉ áp cho lượt lên sau đó. Tắt `READER` giữa ngày thì khách đã lên trước vẫn quẹt xuống và được hoàn (chốt 2026-12-24).
- App, POS và màn nghỉ của đầu đọc chỉ hướng dẫn cách đang bật. `READER` bật mà xe chưa có đầu đọc thì app chỉ hướng dẫn `APP` (nếu bật).

Tham số (chỉnh được, cùng luồng duyệt): đếm ngược 35 giây, lần đo thứ hai ở giây 30, bán kính 100 m quanh trạm, sai số GPS tối đa 50 m, khoảng cách coi là đã rời xe 100 m, chờ xe rời tối đa 3 phút, xe phải ghé trạm trong 15 phút trước đó, vị trí xe cũ quá 60 giây coi như không có.

## Luồng trên app (`APP`)
1. Khách mở thẻ "Chuyến đang đi", bấm "Xuống xe" khi sắp xuống hoặc vừa xuống. App báo lên POS ngay (mục "Báo lên POS").
2. Chưa ở gần trạm nào sau trạm lên thì app hiện "Đang chờ tới trạm" và theo dõi vị trí, tối đa 15 phút. Tới gần trạm thì app đo GPS lần 1, chọn trạm gần nhất nằm sau trạm lên theo chiều chạy → hiện "Xuống tại <trạm>" và đếm ngược 35 giây, nhắc đứng gần trạm và giữ app mở.
3. Giây 30: app đo GPS lần 2, gửi cả hai lần đo, ký bằng khóa thiết bị.
4. Server kiểm: tài khoản có lượt lên chưa ghép, cách `APP` được bật lúc lên, cả hai lần đo trong bán kính của **cùng một trạm**, không phải vị trí giả lập; rồi so với vị trí xe (mục dưới).
5. Đạt → ghi `ScanLogs` `tap = OFF`, `method = APP_GPS`, ghép lượt lên, hoàn chênh ngay; app hiện trạm, số trạm đã đi, tiền hoàn. Không đạt → báo lý do, khách thử lại được.

- **Vẫn trên xe khi xe rời trạm** (lần 2 đã xa trạm, hoặc server báo xe còn ở gần mà điện thoại đã ra khỏi bán kính trạm): app bỏ lần đo đó và tự chờ trạm kế, dùng `exit_id` mới. Không hoàn, không phạt.
- App phải mở suốt lúc chờ; app nhắc điều này. Quá 15 phút thì dừng, khách bấm lại được.
- App không biết lượt nào (màn QR): ghép lượt lên gần nhất trước lần đo 1; nếu lượt đó không xuống qua app được thì coi là lượt đang đi chưa đồng bộ và chờ ghép. App chỉ rõ lượt mà lượt đó có trên server nhưng không hợp lệ (của người khác, quá hạn ghép) thì từ chối ngay.
- Yêu cầu chờ được ghép khi lượt lên về, khi khách mở Trang chủ hoặc chuyến đang đi; hết hạn hoặc không đạt thì báo khách. Ghép muộn mà điện thoại còn gần xe thì không hoàn.
- Áp cho lượt của chính tài khoản, lên bằng QR hay thẻ NFC liên kết đều được; không áp cho thẻ quản lý hộ.
- **Lên xe lúc POS offline** (app chưa có thẻ "Chuyến đang đi"): màn QR có nút "Xuống xe"; app gửi hai lần đo, server ghép khi lượt lên đồng bộ về.
- **Điện thoại mất mạng khi xuống:** vẫn đo và ký tại chỗ, đo tiếp mỗi 15 giây đủ 3 phút vì chưa biết vị trí xe, gửi sau trong 24 giờ.

## Báo lên POS
Lý do: [đặc tả 8.28](../00-dac-ta-tong-quan.md). API: [moc-4](../06-api/moc-4.md).

- Gửi ngay khi khách bấm, song song với việc đo GPS. Gửi lỗi **không được chặn hay làm chậm** việc hoàn tiền.
- Tín hiệu tới đúng máy POS đang giữ ca của chuyến khách đã lên. Mỗi lượt lên báo một lần, kể cả khi khách hủy rồi bấm lại.
- POS phát **một âm riêng**, khác Xanh, Đỏ, Vàng và âm nhắc ngược chiều; hiện dải "N khách xuống · <trạm>" trong 8 giây, không che khung camera, không cần bấm. Nhiều khách trong 3 giây thì kêu một lần, cộng số người. Đang hiện kết quả quét thì chờ xong mới kêu.
- Không hiện tên hay thông tin khách. Không biết trạm của khách thì hiện trạm kế của POS.
- Tín hiệu chỉ để báo: không phải bằng chứng đã xuống, không dùng để tính tiền, không vào chuỗi băm.
- POS mất mạng, chuyến đã kết thúc, hoặc lượt lên chưa đồng bộ: POS không kêu, app báo "Chưa báo được tới xe". Tín hiệu quá 60 giây thì bỏ, không kêu muộn.
- Lượt xuống ở đầu đọc cửa ra không báo lên POS.
- Lưu `ExitSignals` 35 ngày như vị trí xe, không lưu tọa độ khách.

## So ba vị trí: điện thoại, trạm, xe
Xe là xe của lượt lên đang ghép. So theo giờ đo (đã chỉnh lệch giờ), không theo giờ gửi tới.

| Vị trí xe | Server làm |
|---|---|
| Có, xe đã ghé trạm đó và điện thoại đã cách xe từ 100 m | Hoàn chênh ngay |
| Có, xe còn ở gần điện thoại | Chưa hoàn. App báo "Đang chờ xe rời trạm", đo lại mỗi 15 giây; tách nhau thì hoàn. Quá 3 phút thì dừng, khách bấm lại được |
| Có, điện thoại và xe cùng rời trạm | Không hoàn: khách vẫn trên xe |
| Có, nhưng xe không ghé trạm đó trong 15 phút trước | Không hoàn, đánh dấu nghi vấn (`EXIT_NOT_ON_ROUTE`) |
| **Không có** (xe mất mạng, không có GPS, vị trí cũ quá 60 giây hoặc sai số trên 50 m) | **Chỉ dùng GPS điện thoại**: hai lần đo đạt thì hoàn, ghi `PHONE_ONLY` |

- Khách đi bộ khỏi trạm khi xe còn đỗ cũng tính là đã tách: chỉ hai lần đo đầu phải ở gần trạm.
- **Chuyến lên xe bị sự cố:** khách đã sang xe khác nên không so với xe cũ; chỉ dùng GPS điện thoại, ghi `PHONE_ONLY`, không đánh dấu nghi vấn. Ở đầu đọc cửa ra của xe thay thế thì ghép theo tài khoản, bỏ điều kiện cùng biển số.
- Trạm cuối tuyến: không cần chờ tách, vì đã đi hết tuyến nên không lợi được gì.
- **Nguồn vị trí xe:** đầu đọc cửa ra nếu xe có (gắn cố định), không thì POS. Chỉ gửi khi có mạng, đang trong chuyến, tuyến theo số trạm có bật `APP`; 15 giây một lần. Mất mạng thì bỏ, không xếp vào hàng đợi, không vào chuỗi băm.
- Vị trí xe giữ 35 ngày (khớp hạn khiếu nại 30 ngày + dư 5 ngày, cấu hình được). Kết quả so (`THREE_WAY` hoặc `PHONE_ONLY`, khoảng cách tới xe) ghi vào lượt xuống để xử lý khiếu nại về sau.

## Khi có cả hai cách trong một chuyến
Đầu đọc cửa ra được ưu tiên. Đã hoàn qua app mà sau đó đầu đọc trên cùng xe ghi nhận xuống ở trạm xa hơn → tính lại theo đầu đọc, thu lại phần hoàn thừa bằng bút toán, đánh dấu tài khoản nghi vấn.

## Rủi ro chấp nhận
- Bấm từ trên xe làm tăng khả năng gặp rủi ro ngay dưới: xe không có vị trí mà dừng lâu ở một trạm trước nơi khách xuống thì khách được hoàn theo trạm đó. Mức mất tối đa không đổi.
- Khi không có vị trí xe, chỉ còn một GPS: xe dừng ở trạm lâu hơn 35 giây (bến, kẹt xe, đèn đỏ sát trạm) thì khách bấm nút khi vẫn ngồi trên xe có thể được hoàn rồi đi tiếp. Mất tối đa bằng chênh lệch bậc giá một lượt. Không thu lại sau, kể cả khi xe có mạng trở lại.
- Giảm thiểu: tăng thời gian chờ hoặc tắt `APP` cho tuyến bị lợi dụng; báo cáo tỷ lệ lượt hoàn qua app, riêng tỷ lệ `PHONE_ONLY`, theo tuyến, trạm, tài khoản và xe (xe hay tắt GPS sẽ lộ ra).

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Chưa cấp quyền vị trí, GPS tắt | Hướng dẫn bật; không hoàn nếu không đo được |
| Sai số GPS lớn hơn mức cho phép | "Tín hiệu GPS yếu, ra chỗ thoáng và thử lại" |
| Lần 2 không còn gần trạm | Không hoàn; app tự chờ trạm kế. Khách đã xuống thật thì quay lại gần trạm |
| Thoát app khi đang đếm hoặc đang chờ xe rời | Hủy, bấm lại từ đầu |
| Phát hiện vị trí giả lập | Từ chối, đánh dấu tài khoản nghi vấn |
| Trạm chọn sai do hai trạm gần nhau | Lấy trạm gần nhất theo chiều chạy; sai thì khiếu nại ([complaint](complaint.md)) |
| Gửi lại do mạng chập | Cùng UUIDv7, chỉ hoàn một lần |

## Tiêu chí nghiệm thu
- Đứng gần trạm đủ thời gian → hoàn đúng chênh lệch; đi khỏi trạm trước lần đo 2 → không hoàn.
- Ngồi trên xe đang dừng lâu ở trạm rồi bấm: không hoàn; xe chạy tiếp cùng điện thoại vẫn không hoàn.
- Xuống thật, xe chạy đi: hoàn trong vài chục giây. Tắt mạng máy trên xe: vẫn hoàn theo GPS điện thoại, lượt ghi `PHONE_ONLY`.
- Xe hỏng giữa chuyến, khách sang xe khác rồi xuống: vẫn được hoàn chênh, không bị nghi vấn.
- Tắt `APP`: nút không hiện và API từ chối; tắt `READER`: khách lên sau đó thì đầu đọc báo không áp dụng; tắt cả hai: không lượt mới nào được hoàn.
- Chuyến lên xe trước khi tắt vẫn hoàn được.
- Bấm khi còn trên xe: POS kêu trong 5 giây, chưa hoàn; xuống ở trạm sau thì hoàn theo trạm xuống thật.
- Bấm nhiều lần, gửi trùng đồng thời: POS kêu một lần. POS của xe khác, ca khác không nhận được.
- API báo POS lỗi hoặc chậm: việc hoàn tiền vẫn chạy bình thường.
