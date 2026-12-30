# Handoff

## Chia file (AI tự chọn theo lượng context của task)
- Task lớn: một task một file `YYYY-MM-DD-<slug>.md`.
- Task trung bình: tối đa 2 task liên quan trong một file.
- Task nhỏ: gộp nhiều task vào `YYYY-MM-small-<chủ-đề>.md`.

Viết theo `_TEMPLATE.md`, theo mục "Ghi tài liệu có chọn lọc" trong `AGENTS.md`:
- Handoff ghi **điều người sau cần biết**, không phải nhật ký. Quyết định đã ghi vào docs thì chỉ link tới mục docs đó.
- Mục nào không có gì thì bỏ. Task nhỏ có thể chỉ 3–5 dòng.
- Khi ghi vào file đã có: đọc lại ngay trước khi ghi, chỉ nối vào cuối, không sửa phần của AI khác.
Sau đó thêm một dòng vào bảng dưới (mới nhất ở trên).

## Danh sách

| Ngày | Gói | Tóm tắt một dòng | File |
|---|---|---|---|
| 2026-12-30 | P10 | Màn chờ Web Admin: xe buýt 3D xoay 360° (video render sẵn), xe chạy theo vạch tiến độ khi chào mừng | `2026-12-26-web-hieu-ung-cd.md` |
| 2026-12-30 | P12 | Bộ nhận diện logo ở đầu README gốc | `2026-12-small-thuong-hieu-readme.md` |
| 2026-12-30 | P11 | Đối chiếu báo cáo trên Google Docs với docs và code, sửa trực tiếp; docs đồng bộ theo báo cáo Waterfall, SOS và phản ánh dịch vụ thuộc F5; còn 2 điểm mở | `2026-12-small-tai-lieu.md` |
| 2026-12-29 | P01, P02, P11 | Đồng bộ docs với code (72 bảng, 297 endpoint, use case, yêu cầu); BE 640, DB 23, web 49, api-client 82, app 251 pass; sẵn sàng viết báo cáo, còn thiếu sơ đồ UML | `2026-12-29-dong-bo-docs.md` |
| 2026-12-29 | P12, P10 | Web Admin một theme chung, thẻ vai trò là điểm nhấn; nhãn trạng thái có hình; web 49 test pass; chưa commit | `2026-12-small-design.md` |
| 2026-12-29 | P12, P07–P10, P13 | Icon bốn app và favicon Web Admin theo hướng "cận cảnh kính trước"; đã xem trên máy ảo; chưa commit | `2026-12-small-design.md` |
| 2026-12-29 | P07–P09, P13, P06 | POS, Nhân viên, Quầy: màn ngang cho máy tính bảng, thanh điều hướng tráng gương, đăng nhập mới; chuyển tab mượt (cả App Hành khách); sửa tên trạm "Gần Gần"; chờ thử | `2026-12-29-giao-dien-pos-nhan-vien-quay.md` |
| 2026-12-28 | P05–P08, P02 | Kế hoạch khách thấy vị trí xe trên bản đồ lấy từ POS; đã duyệt, chưa có code | `2026-12-28-vi-tri-xe-cho-khach.md` |
| 2026-12-28 | P07, P02 | App Hành khách: thanh điều hướng cánh chim, tìm tuyến theo tên trạm không dấu, màn đăng nhập và mở app có logo động, API `public/stops` | `2026-12-28-thanh-canh-chim.md` |
| 2026-12-28 | P02, P03, P10, P11 | Cập nhật trước SRS: OTP nhớ trình duyệt 30 ngày, một Admin là đủ, dữ liệu mẫu 30 ngày, đơn vị SaigonBus và Phương Trang; migration `0038` | `2026-12-28-cap-nhat-truoc-srs.md` |
| 2026-12-28 | P02–P11, P13 | Sửa hết lỗi QA và lỗi handoff còn tồn đọng (trừ sửa tuyến trên bản đồ), migration `0037`; BE 613, DB 15, web 46, api-client 76, app 236 pass; chờ test tay | `2026-12-28-sua-loi-ton-dong.md` |
| 2026-12-27 | P10, P01, P03, P05 | Tách web Quản lý Khai thác và Quản lý Vé và khách hàng, migration `0036` | `2026-12-27-tach-quan-ly-trung-tam.md` |
| 2026-12-27 | P10, P01, P03, P13 | Nâng cấp Web Quản lý đơn vị: gộp Tổng quan với Báo cáo, thưởng và khoản riêng, migration `0035` | `2026-12-27-nang-cap-web-quan-ly-don-vi.md` |
| 2026-12-27 | P10, P03 | Nâng cấp Web IT đơn vị | `2026-12-27-nang-cap-web-it.md` |
| 2026-12-27 | P11 | PDF màn hình 20 trang chia theo vai trò, ảnh Web Admin mới | `2026-12-small-tai-lieu.md` |
| 2026-12-27 | P12, P10 | Logo động ở màn đăng nhập và menu Web Admin: trống xoay một vòng, đèn chớp theo nhịp trống; web 44 pass; chưa commit | `2026-12-small-design.md` |
| 2026-12-27 | P10, P06 | Nâng cấp Web Admin cho Admin: Chờ duyệt đủ thông tin và có xác nhận, Tổng quan mới, Báo cáo sửa lỗi và thêm Thu hộ tại quầy, Nhật ký tiếng Việt; BE 549, web 38, api-client 65 pass; chờ review | `2026-12-27-nang-cap-web-admin.md` |
| 2026-12-27 | P10 | Màn đăng nhập Web Admin: Liquid Glass, đồng hồ ngày giờ thực TP.HCM (bỏ pill `GO`), hiệu ứng dịu đèn/đèn pin mật khẩu, hoạt ảnh chào mừng sau đăng nhập; 34/34 test pass | `2026-12-26-web-hieu-ung-cd.md` |
| 2026-12-27 | P11, P12 | PDF 11 trang màn hình để báo cáo; trang Figma mới chứa ảnh chụp app thật | `2026-12-small-tai-lieu.md` |
| 2026-12-27 | P11 | PDF tổng quan 4 trang cho nhóm | `2026-12-small-tai-lieu.md` |
| 2026-12-26 | P02, P05–P08 | Khách báo xe đón lên POS, dẫn đường đi bộ theo phố (OSRM tự chạy); POS chuyển sang GPS chính xác cao; DB 13, BE 533, JS/TS 310 pass; APK POS `0.2.3`, Hành khách `0.2.4` (nền bản đồ dự phòng qua gateway, tìm đường nhanh hơn) | `2026-12-26-bao-xe-don.md` |
| 2026-12-26 | P02–P11, P13 | Review BigUpdate: sửa lỗi 500, quyền, eKYC, lương, tiền; đính chính bug ghi nhầm "xong"; APK `0.2.1`, ngưng bản cũ; DB 13, BE 508, JS/TS 297 pass | `2026-12-26-bigupdate-trien-khai.md` |
| 2026-12-26 | P02–P11, P13 | BigUpdate QA 300 TC + Force Update 4 app (`v0.2.0`) + eKYC CCCD tự điền/auto-approve/hậu kiểm thu hồi (`0031`–`0032`) + build 4 APK (`downloads/apps.json`); DB 13, BE 493, JS/TS 288 pass | `2026-12-26-bigupdate-trien-khai.md` |
| 2026-12-26 | P01–P13 | Phân tích QA 300 TC (201 Pass, 94 Fail / 86 bug, 5 Blocked) và lập kế hoạch BigUpdate 6 đợt (`context/plan-bigupdate-qa-300tc.md`) | `2026-12-26-bigupdate-qa-300tc.md` |
| 2026-12-26 | P10, P02 | Màn chờ xe buýt và chuyển động mới cho Web Admin; CI xanh thì tự deploy | `2026-12-26-web-hieu-ung-cd.md` |
| 2026-12-26 | P02, P03 | Review trang OTP: bản demo bắt buộc `DEV_OTP_TOKEN`, bỏ token qua URL, hiện mã đã khóa; `gateway` luôn nạp lại cấu hình; viết CI, CD, cấu hình AWS (chưa deploy), nút tải 4 APK ở màn đăng nhập Web Admin; DB 13, BE 492 pass | `2026-12-25-dev-otp-web.md` |
| 2026-12-25 | P02, P03 | Trang Web Dev `/dev-otp` và API `/api/v1/dev/otps` in-memory (chỉ `dev`/`demo`, hỗ trợ `DEV_OTP_TOKEN`); DB 13, BE 488, `nginx -t` pass | `2026-12-25-dev-otp-web.md` |
| 2026-12-25 | P02, P03, P05, P07, P08, P10, P13 | Nâng cấp theo tác nhân (7 đợt, migration `0026`–`0030`): IT1/2/8–10, tách Quản lý Trung tâm, phản ánh dịch vụ, nộp ngân hàng; DB 13, BE 483 pass; chờ review | `2026-12-24-nang-cap-tac-nhan.md` |
| 2026-12-24 | P05, P10, P03 | Vá kiểm soát chéo: đóng ca cưỡng bức, đổi số qua yêu cầu hỗ trợ; đề xuất nâng cấp IT đơn vị và tác nhân khác | `2026-12-24-tac-nhan.md` |
| 2026-12-24 | P13, P07 | App Nhân viên: làm thử giao diện cùng ngôn ngữ App Hành khách, chạy điện thoại và máy tính bảng; đã duyệt | `2026-12-24-giao-dien-nhan-vien.md` |
| 2026-12-24 | P10, P02 | Sửa đổi số điện thoại qua yêu cầu hỗ trợ (IT và Quản lý đơn vị đều bị chặn nhầm) | `2026-12-24-ho-tro.md` |
| 2026-12-24 | P13, P10 | Xin nghỉ: ca đang mở chỉ chặn ngày đó; form tự đẩy ngày kết thúc | `2026-12-24-xin-nghi.md` |
| 2026-12-24 | P05 | App Soát vé tự đăng xuất trong khoảng 5 giây khi máy hoặc phiên bị thu hồi; đã thử trên máy tính bảng | `2026-12-24-pos-thu-hoi.md` |
| 2026-12-24 | P02, P10 | Nạp lịch chạy tham khảo cho 159 tuyến (`tb.sh load-timetables`) | `2026-12-24-lich-chay.md` |
| 2026-12-24 | P10 | Thêm nhóm giá kèm giá qua luồng Admin duyệt (Web Admin, BE08) | `2026-12-24-nhom-gia.md` |
| 2026-12-24 | P05, P08, P10 | Nút SOS trên POS (giữ 2 giây), hộp cảnh báo trên Web Admin, migration `0025` | `2026-12-24-sos.md` |
| 2026-12-24 | P07, P03 | App Hành khách: Trang chủ đầy nội dung, màn Đối tượng ưu tiên (HSSV, người cao tuổi), thông tin tài khoản | `2026-12-24-trang-chu-doi-tuong.md` |
| 2026-12-24 | P04, P07, P10 | Nạp ví VietQR khách tự xác nhận (demo), màn tài khoản nhận tiền ở Web Admin; cổng webhook để sau | `2026-12-24-nap-tien-that.md` |
| 2026-12-24 | P04, P05, P07 | Test App Hành khách trên máy tính bảng: sửa Xem trước giá, màn chờ mới, nút xem đường tuyến, nạp 175 tuyến OSM; trang chủ còn thiếu trần ngày và vé tháng | `2026-12-24-test-tablet.md` |
| 2026-12-24 | P04–P08 | Review Mốc 4, sửa lỗi giá, đường tuyến, tìm kiếm, xuống xe, quyền Android; TS06 đạt luồng chính trên máy thật và máy ảo; còn GPS ngoài đường | `2026-12-24-ts06-review.md` |
| 2026-12-24 | P01, P04–P08 | Docs, hợp đồng API và 6 gói của Mốc 4: tìm địa điểm, gợi ý tuyến, POS kêu khi khách bấm xuống; chưa có code | `2026-12-24-moc-4-docs.md` |
| 2026-12-24 | P05 | BE14 (chờ review): server chuyển tín hiệu xuống xe tới đúng POS (migration `0019`); phát hiện lỗi đầu đọc gửi vị trí xe | `2026-12-24-moc-4-docs.md` |
| 2026-12-24 | P04, P05, P08, P09, P13 | Review và chạy máy ảo App Quầy, đầu đọc, App Nhân viên với server thật; sửa lỗi mất mạng, bàn phím, quyền vị trí; còn máy thật và TS05 | `2026-12-23-ui-part-2.md` |
| 2026-12-23 | P02–P05, P08–P10 | Review vòng 2 (13 lỗi backend, migration `0018`): DB 8/8, BE 372/372, FE pass; chờ review | `2026-12-23-review-part-1.md` |
| 2026-12-23 | P02–P13 | Sửa review đợt 8–10 Phần 1 (Backend A1–A11, B12–B20, C): DB 8/8, BE 352/352, FE pass | `2026-12-23-review-part-1.md` |
| 2026-12-23 | P07–P11, P13 | Đợt 10 (chờ review): BE12, FE12 (`mobile/staff`), TS05 (FE 189 pass, BE 342/344 pass) | `2026-12-23-dot-10.md` |
| 2026-12-23 | P03–P05, P08, P09 | Đợt 9 (chờ review): BE11 + FE11 App Quầy (`mobile/counter`) và Đầu đọc cửa ra (`EXIT_READER`) | `2026-12-23-dot-9.md` |
| 2026-12-23 | P02, P03, P06, P10 | Đợt 8 (chờ review): đóng nợ Đợt 6–7, hoàn thành BE09, BE10, FE10, TS04 (DB 8, BE 335, FE 181 pass, gateway demo đạt) | `2026-12-23-dot-8.md` |
| 2026-12-23 | P02, P03, P07, P10, P13 | Tên tuyến đổi đúng ngày hiệu lực; báo khách và nhân viên khi duyệt và vào ngày hiệu lực (migration `0013`); App Nhân viên mới có API | `2026-12-23-dot-7.md` |
| 2026-12-23 | P04, P05, P07, P08, P10 | Nghiệm thu đợt 7: sửa nạp hộ vào sai ví, lách duyệt trùng, tự bật lại cách xuống bị tắt khẩn cấp, sai khóa giảm HSSV; chờ máy thật, gateway, so Figma | `2026-12-23-dot-7.md` |
| 2026-12-23 | P02, P04, P05, P10 | Đợt 7: BE08 xong (migration `0011`, API & test), DB03 đo 1M lượt (`0012_db03_indexes`, 13–77ms→0.03–0.11ms), FE09 Web Admin code/build xong; bổ sung N2/N3 và POS `CHILD_QR_ENABLED` offline | `2026-12-23-dot-7.md` |
| 2026-12-23 | P02–P05, P07, P08, P10 | Nghiệm thu đợt 6 lần 2: BE07, BE13 xong; FE08 chờ máy thật và so Figma | `2026-12-23-dot-6.md` |
| 2026-12-23 | P02, P03, P04, P05, P07, P08 | Review đợt 6: sửa giá mới chưa áp vào quét thật, GPS xuống xe giả, các lỗ hổng hoàn tiền; BE07, BE13, FE08 còn dở | `2026-12-23-dot-6.md` |
| 2026-12-23 | P02, P04, P05, P07, P08, P10, P11 | Nghiệm thu đợt 5: đối soát tiền ca, báo cáo, thẻ và nghi vấn, đóng gói demo, APK qua LAN; TS03 còn chờ hai điện thoại thật | `2026-12-23-dot-5.md` |
| 2026-12-23 | P05, P07, P08 | Nghiệm thu đợt 4: soát vé khi mất mạng, đồng bộ, QR ký thật; còn phần kiểm trên máy thật | `2026-12-23-dot-4.md` |
| 2026-12-23 | P04, P05, P07, P08, P10 | Nghiệm thu đợt 3: ví, ca, quét online, app Hành khách và Soát vé chạy với server thật; giữ phiên Web Admin | `2026-12-22-dot-3.md` |
| 2026-12-22 | P03, P06, P10 | Đợt 2: Web Admin 32 khung, duyệt máy bằng khóa ECDSA, tuyến và trạm; đã ghép server thật | `2026-12-22-dot-2.md` |
| 2026-12-22 | P01, P07, P08, P10 | FE01: hợp đồng API mốc 1, chốt `cccd_hash_key`, sửa BE00 bỏ `password`, client + giả lập fetch, 10/10 test | `2026-12-22-fe01.md` |
| 2026-12-22 | P02, P03 | Nghiệm thu đợt 1: sửa các lỗi bảo mật, phân quyền của BE00; FE01 có bản nháp kiểu dữ liệu | `2026-12-22-dot-1.md` |
| 2026-12-22 | P12, P07–P10, P13 | Figma thêm 21 khung cho khớp docs; chụp 267 khung kèm số đo về `docs/07-ui-ux/figma/`, gắn vào từng gói | `2026-12-22-dot-1.md` |
| 2026-12-22 | P07, P08 | Sửa `ui-mobile` cho khớp Figma (font, icon, nút, thanh dưới, mặt kính), màn mẫu G1 và H1 | `2026-12-22-dot-1.md` |
| 2026-12-22 | P01–P03, P07–P10 | Đợt 1 (DB01, TL01, FE00 chờ máy thật, BE00): schema 25 bảng, 3 đặc tả, workspace/UI/Keystore emulator, backend identity + gateway | `2026-12-22-dot-1.md` |
| 2026-12-22 | P01–P13 | **Timeline công việc: 39 gói gom thành 12 đợt, kèm lời giao cho AI khác** | `2026-12-22-timeline-cong-viec.md` |
| 2026-12-22 | P02 | Kế hoạch Docker: dịch vụ, cổng, lệnh `tb.sh`, chia về DB01, BE00, FE06, BE06 | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01–P06, P08–P10, P13 | Script sắp đúng thứ tự trạm 5 tuyến demo; vá 5 quy tắc vận hành (đóng ca cưỡng bức, xe hỏng, trả thẻ, phân ca trước, tính công) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P04, P05, P08–P10 | Bổ sung 7 quy tắc vận hành thực tế (đóng ca cưỡng bức, phân ca trước khi `PENDING`, chặn âm quỹ quầy, giữ vị trí xe 35 ngày) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P04, P05, P07 | Chốt thẻ lạ khi offline, QR không cần eKYC, trần giá, hoàn và phạm vi vé kỳ (đặc tả mục 4, 5, 8.7) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01–P11, P13 | Rà bản 38 gói: sửa điều kiện xong bị vòng, tách BE13 (39 gói), thêm bảng mã gói cũ sang mới | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01–P11, P13 | Tạo repo GitHub private, gom `handoff-docs/` 58 → 38 gói (khớp ERD 48 bảng), kéo spike Keystore lên FE00 | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P02 | Rà ERD (48 bảng), thêm từ điển dữ liệu và đặc tả SQLite trên POS; giá và cách tính của tuyến lưu theo thời kỳ | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01–P03, P10 | Kiểm quyền nhiều lớp: ba tài khoản database, API mặc định từ chối, báo cáo bắt buộc có phạm vi (`docs/08-security/`) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P07, P08 | Hướng dẫn đưa mã QR vào camera trên POS và đầu đọc, hai mức (`scan-ticket.md`) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P04, P07, P08 | Hoàn tiền xuống xe: so vị trí điện thoại, trạm, xe; xe không có vị trí thì chỉ dùng GPS điện thoại (đặc tả 8.20) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P03, P08–P10 | Máy POS, máy quầy mới phải được IT đơn vị duyệt (đặc tả 8.19), chặn máy cá nhân; Figma chưa vẽ. NFC: có code, chưa có thiết bị thử (đặc tả 8.4) | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01–P11, P13 | Hoàn thiện kế hoạch: 58 gói, thêm nhóm tài liệu, QR ký thật, đóng gói demo; bảng độ phủ yêu cầu | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P01, P11 | 7 sơ đồ Use Case, đặc tả 15 use case chính | `2026-12-22-kien-truc-backend.md` |
| 2026-12-22 | P12 | Figma thêm 27 khung theo quyền mới, đơn vị vận tải, xe; xuất logo, icon, màu về `docs/07-ui-ux/` | `2026-12-22-kien-truc-backend.md` |
| 2026-12-22 | P01–P13 | Phạm vi code thành toàn hệ thống; backend 6 module, phiên lưu ở server; thêm đơn vị vận tải; kế hoạch 3 mốc, 43 gói | `2026-12-22-kien-truc-backend.md` |
| 2026-12-22 | P02–P11 | Thêm `handoff-docs/`: kế hoạch và 30 gói frontend, backend, database, test; làm frontend trước | `2026-12-22-ke-hoach-code.md` |
| 2026-12-22 | P12, P03 | Đăng nhập Web Admin, thẻ phiên theo đơn vị, danh sách phiên đang mở (đề xuất) | `2026-12-22-de-xuat-pdf.md` |
| 2026-12-22 | P12, P13 | App Nhân viên chia theo vai trò: nhân viên xe, thu ngân, kiêm hai vai trò | `2026-12-22-de-xuat-pdf.md` |
| 2026-12-22 | P12, P10 | Web Admin: mỗi vai trò một kiểu thanh menu, thêm 57 khung để mục menu và tab con nào cũng có màn | `2026-12-22-de-xuat-pdf.md` |
| 2026-12-22 | P11, P12 | PDF đề xuất mới 20 trang theo 6 vai trò, 26 màn; bản cũ còn giữ, chờ người dùng quyết | `2026-12-22-de-xuat-pdf.md` |
| 2026-12-22 | P01, P10, P12, P13 | Thêm vai trò IT đơn vị (đặc tả 8.22, `support-ticket.md`), menu và màn cho IT, App Nhân viên có báo lỗi; sửa logo bị chìm trên nền xanh | `2026-12-20-figma-prototype.md` |
| 2026-12-22 | P12, P10 | Web Admin thêm 3 khung cấp tài khoản và chọn vai trò (AA5, AD5, AD6) | `2026-12-20-figma-prototype.md` |
| 2026-12-22 | P12 | Chọn hướng "Kính trước", áp cho 111 khung của 6 phần, nối prototype, xóa bản phác cũ | `2026-12-20-figma-prototype.md` |
| 2026-12-22 | P12, P08, P01 | Phác lại UI theo đặc tả mới trên file Figma mới: POS tạm xong (bỏ mã kích hoạt máy, bỏ đối chiếu CCCD, thêm luồng bán vé lẻ), các phần còn lại (Hành khách, đầu đọc cửa ra, Nhân viên, Quầy, Web Admin) có bản phác 1 chờ góp ý | `2026-12-20-figma-prototype.md` |
| 2026-12-22 | P01, P13 | Chốt 5 vai trò, chủ hệ thống là Trung tâm; thêm bàn giao tiền, duyệt thay đổi, App Nhân viên riêng (xin nghỉ), đăng ký máy bằng mã kích hoạt, hoàn chênh bằng GPS trên app, xác minh người cao tuổi và trẻ em không cần thẻ | `2026-12-22-roles.md` |
| 2026-12-21 | P01, P05, P10, P12 | Web Admin: tài khoản, lịch chạy, sinh ca, phân ca tuần, điều độ, kế hoạch so với thực tế (docs); Make khôi phục sau sự cố backend, hết credit | `2026-12-21-pos-route-exit-reader.md` |
| 2026-12-21 | P01, P09, P12 | App Quầy: tra cứu theo chuyến, gợi ý nạp theo số dư tối thiểu, đổi thẻ lỗi miễn phí, phiếu hướng dẫn | `2026-12-21-pos-route-exit-reader.md` |
| 2026-12-21 | P01, P04, P07, P12 | Ưu đãi cộng dồn; tuyến theo số trạm thu khi lên theo giá đã áp ưu đãi; Make bổ sung xem trước giá, nạp tiền, đánh giá chuyến | `2026-12-21-pos-route-exit-reader.md` |
| 2026-12-21 | P01, P07 | Chốt 8 gợi ý App Hành khách cũ vào đặc tả mục 4 (lịch sử, nợ, đổi máy, xem trước giá, nạp tiền, đánh giá, cache, trần) | `2026-12-21-pos-route-exit-reader.md` |
| 2026-12-21 | P01, P07, P12 | App Hành khách: số dư tối thiểu, thẻ Chuyến đang đi, lịch sử ghép lượt lên/xuống | `2026-12-21-pos-route-exit-reader.md` |
| 2026-12-21 | P01, P04, P05, P08, P10, P12 | POS cầm tay + đầu đọc cửa ra, giá bậc số trạm thay vùng, sơ đồ lộ trình; demo Figma Make | `2026-12-21-pos-route-exit-reader.md` |
| 2026-12-20 | P12 | Làm lại giao diện prototype theo hướng biển báo xe buýt (LED, biển số tuyến) | `2026-12-20-figma-prototype.md` |
| 2026-12-20 | P12 | Prototype Figma 17 màn + 4 trạng thái quét POS, token/component, 67 tương tác | `2026-12-20-figma-prototype.md` |
| 2026-12-20 | P01, P04, P05, P07, P08 | Đổi sang "Ghi nhận khi offline": bỏ vé offline giữ tiền, số dư chip, con dấu; thẻ là mã định danh | `2026-12-small-design.md` |
| 2026-12-20 | P01, P04, P05, P09, P10 | Viết 5 chức năng còn lại (thẻ, vé offline, ưu đãi, khiếu nại, đối soát ca) và ERD đủ cột | `2026-12-small-design.md` |
| 2026-12-20 | P01, P04, P05, P08 | Grill 9 đợt (thẻ NFC, con dấu 72h, ca/chuyến, ưu đãi, kỹ thuật); viết 4 chức năng cốt lõi | `2026-12-small-design.md` |
| 2026-12-20 | P01, P09 | Quầy đổi sang App Quầy Android riêng, bỏ Web Quầy và NFC Bridge | `2026-12-small-design.md` |
| 2026-12-20 | P01, P08, P09 | Vé lẻ chỉ bán trên POS (in biên lai), quầy chỉ bán thẻ và nạp tiền | `2026-12-small-design.md` |
| 2026-12-20 | P01, P08 | Hạn chờ server 700 ms, Circuit Breaker N = 3, health check 10 giây | `2026-12-small-design.md` |
| 2026-12-16 | P01 | README thành nguồn chuẩn cây thư mục; đặc tả mục 9 chỉ link | `2026-12-small-setup.md` |
| 2026-12-16 | P01, P02 | Sắp lại cây thư mục: module backend đủ 4 tầng, khung rỗng, demo/data dời chỗ | `2026-12-small-setup.md` |
| 2026-12-16 | P01 | Sửa lệch "6 bước", README gốc; đính chính NFC Bridge và vé lẻ đã chốt | `2026-12-small-design.md` |
| 2026-12-16 | P01 | Chỉ làm xe buýt, Metro là hướng mở rộng; 8 gợi ý App Hành khách chờ chốt | `2026-12-small-design.md` |
| 2026-12-16 | P01 | Grill: phương pháp, vé lẻ, vai trò, Admin 2 cấp, số liệu giá, phạm vi code F1–F5 | `2026-12-small-design.md` |
| 2026-12-16 | P01 | Chốt Online-First/Offline Fallback và vé offline giữ tiền trước | `2026-12-small-design.md` |
| 2026-12-16 | (chung) | Thêm luật ghi tài liệu có chọn lọc; rút gọn mẫu handoff | `2026-12-small-design.md` |
| 2026-12-16 | P01, P09 | Chốt quầy là Web Quầy + NFC Bridge (đầu đọc USB); cập nhật đặc tả và docs | `2026-12-small-design.md` |
| 2026-12-16 | P01 | Dựng khung skills/docs/context; dọn file trùng ở gốc | `2026-12-small-setup.md` |
