# UI/UX

Trạng thái: đặc tả 28 màn hình, đã vẽ đủ (2026-12-22). Giao diện mới (hướng "Kính trước") đã áp cho cả 6 phần và nối prototype, xem mục "Giao diện hiện hành"; prototype 17 màn và demo Figma Make là bản cũ.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 4](../00-dac-ta-tong-quan.md).

## Tóm tắt
- Số màn từng app: xem đặc tả mục 4 (link ở trên).
- App Quầy hiện trạng thái NFC (đang bật / tắt / có thẻ áp vào).
- Màn hình quét: Xanh/Đỏ/Vàng ("Đã quẹt", đặc tả 8.10) + âm thanh, hiện trạng thái Online/Offline, nút bán vé lẻ (in biên lai) / lượt thủ công.
- Màn tìm đường và dải "khách xuống" trên POS **chưa có khung Figma**: đã dựng theo component sẵn có (2026-12-24).
- Bản đồ (chỉ App Hành khách) dùng Leaflet, tile MapTiler, dự phòng tile OSM. Demo hiện có: `demo/index.html`, `demo/all-routes.html`, `demo/metro.html`.

## Prototype 17 màn (bản cũ, không dùng nữa)
- File: [TicketBus – Prototype](https://www.figma.com/design/kYGnn2kX0vdW4LL6y3Ww3p) (team Figma "Khoa Project"). Trang `Prototype` có đủ 17 màn; trang `Components` chứa component dùng chung.
- Bấm thử bằng Present, chọn một trong 4 flow: App Hành khách, App Soát vé – POS, App Quầy, Web Admin.
- POS có thêm 4 khung kết quả quét: Hợp lệ (Xanh), Từ chối (Đỏ), Đã quẹt (Vàng), Offline – "Đã ghi nhận" (Xanh, không hiện giá). Màn quét có nút "Giả lập" để mở từng khung. Ba khung online tự quay về màn quét sau 2,5 giây.
- Kích thước khung: mobile 360×800, App Quầy 1024×768 (tablet ngang), Web Admin 1440×900.
- Hướng thiết kế: lấy từ biển báo xe buýt TP.HCM. Thứ nổi bật duy nhất là **bảng đèn LED** (chữ hổ phách trên nền tối) và **biển số tuyến**; phần còn lại giữ yên.
  - Ví và mã QR làm thành cuống vé có răng cưa.
  - Danh sách phẳng, kẻ mảnh, không đóng khung.
- Design system (biến Figma, collection `TicketBus`; component ở trang `Components`):
  - Font: Barlow Condensed cho số tuyến, số tiền và tiêu đề lớn; Be Vietnam Pro cho chữ thân. Cỡ chữ thân tối thiểu 13px, chữ chính 15–16px.
  - Màu: xanh xe buýt `#00754A`, xanh rêu `#0B3D2A`, hổ phách LED `#FFB547` (chỉ dùng trên bảng đèn), nền giấy `#EEF2EC`, mực `#13241B`.
  - Màu kết quả quét: Xanh `#0E9F4F`, Đỏ `#DA3B2B`, Vàng `#F2B705`, mất mạng xám `#59646B`.
  - Lưu ý khi chỉnh: chữ Barlow cỡ lớn cần line-height ≥ 1,1 lần cỡ chữ, nếu không sẽ mất dấu dưới (ví dụ chữ "quẹt").
- Số liệu và giá trên màn hình là dữ liệu minh họa. Giá thật do Quản lý Trung tâm soạn, Admin duyệt (đặc tả mục 5).

## Giao diện hiện hành
- **Bản chụp trong repo để đối chiếu khi code: [figma/](figma/README.md)**, 267 khung kèm số đo, xếp theo gói. Danh sách khung hiện hành ở đó; số khung ghi ở các dòng dưới là lúc vẽ lần đầu (246).
- File: [TicketBus – UI/UX Template](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt) (team "Khoa Project"): `01 · Soát vé POS` (mã A1–F4), `04 · Hành khách` (35 khung, mã G1–N7), `05 · Đầu đọc cửa ra` (mã P1–Q5), `08 · Nhân viên` (42 khung, mã R1–R15, S1–S6, T1–T12, TA1–TA9), `06 · Quầy` (mã U1–X3; đăng nhập U5, U6; V4 chọn lý do là màn đầu khi phục vụ khách), `07 · Web Admin` (111 khung, mã AA1–AF11, đăng nhập AG1–AG11 (bỏ AD8, AD11, AD12, AE4); AF là menu của IT đơn vị; tạo, sửa tài khoản và vai trò ở AA5, AA6, AF4, AF5); `99 · Bản cũ` giữ bản phác POS đầu.
- Trang Figma `10 · Màn hiện hành (ảnh chụp 27/12/2026)`: 15 ảnh chụp app thật để đối chiếu, người dùng chọn ảnh thay vì vẽ lại; không sửa từng lớp được. Khung ở trang 01–08 chưa cập nhật theo app.
- Góp ý theo mã khung. Một màn trong đặc tả gồm nhiều khung (trạng thái), nên 246 khung ứng với 28 màn (POS 28, Hành khách 35, đầu đọc 10, Nhân viên 42, Quầy 20, Web Admin 111).
- Đã áp nhận diện theo logo cho mọi trang (2026-12-22). Bảng màu, chữ, quy tắc: trang `02 · Foundations` và biến màu Figma, collection `TicketBus`.
- **Giao diện hiện hành: hướng "Kính trước"** (người dùng chọn 2026-12-22), đã áp cho mọi khung. Bản phác cũ đã xóa, xem lại bằng Version history của Figma, bản "Trước khi xóa bản phác cũ".
  - Ý tưởng: mỗi màn là đầu xe buýt trong logo. Thân xanh, một mặt kính viền đồng chứa điều quan trọng nhất, phần nhiều chữ nằm trên tấm ngà.
  - Quy tắc màu, chữ, bo góc: trang `02 · Foundations`. Component: trang `03 · Components`.
  - Trang `09 · Hướng thiết kế` giữ 2 hướng đã so sánh; hướng B "Đường tuyến" không dùng.
- **Màu Web Admin (người dùng chốt 2026-12-29: một theme, một điểm nhấn):** mọi vai trò dùng chung menu `#06281C`, nút và link `#075B3C`, nền trang `#F3F6F4`, thẻ trắng. Phân biệt vai trò chỉ bằng **thẻ vai trò** tô đặc, có icon: Admin `#E9B44C`, Khai thác (và người giữ cả hai phạm vi) `#6FD0A0`, Vé và khách hàng `#DCCBFA`, Quản lý đơn vị `#FFFDF7`, IT đơn vị `#5AB4E0`. Màu này còn ở icon thẻ xác nhận phiên và vạch dưới menu khi thu gọn, không dùng chỗ khác. Thay các bảng màu riêng theo vai trò trước đây; Figma trang `07` chưa cập nhật.
  - Năm màu nhấn khác nhau cả khi mù màu. Nhãn trạng thái luôn có hình đi cùng màu (`Badge.tsx`): xanh ✓, vàng đồng hồ, đỏ !; nhãn chỉ gọi tên loại thì dùng `plain`.
  - Dưới logo luôn có nhãn vai trò và phạm vi (Trung tâm: Khai thác, Vé và khách hàng, hoặc cả hai với menu chia hai nhóm). Không dùng Xanh/Đỏ/Vàng kết quả quét làm màu phân biệt vai trò.
  - Mục chỉ được xem nằm trong nhóm "Chỉ xem" ở cuối menu; trên màn có component `Dải chỉ xem` ghi ai là người sửa được.
  - Trang `07 · Web Admin` chia 4 khu theo vai trò; mỗi hàng là một mục menu, màn bên trong mục đó nằm cùng hàng. Không vẽ, không liệt kê màn mà vai trò không dùng (người dùng yêu cầu).
- **Màn chờ (người dùng duyệt 2026-12-24, chưa vẽ trên Figma; bản mẫu [loading.html](../../demo/loading.html)):** ý "xe nổ máy", dùng logo và trống đồng nguyên bản, không xoay, không vẽ lại. Mới áp cho App Hành khách; app nhân viên chỉ nên dùng cần gạt nước.
  - Mở app khi đã đăng nhập (đổi 2026-12-28, người dùng duyệt mẫu [mo-app-dang-nhap.html](../../demo/mo-app-dang-nhap.html)): đèn bật, ánh sáng dâng lên kính, đôi cánh chim Lạc bung ra rồi hạ xuống thành thanh cánh chim, khoảng 1,5 giây. Chờ lâu thì hai đèn chớp theo nhịp trống như Web Admin.
  - Chưa đăng nhập: màn mở app chỉ là nền xanh; màn đăng nhập chạy logo động như Web Admin rồi bung cánh, mỗi lần mở app một lần. Tấm nhập số lên từ giây thứ nhất, không bắt khách chờ hết hoạt ảnh. Dữ liệu tải song song, tải xong thì vào ngay sau khi sáng đủ.
  - Trang chủ: hiện đủ khung và nút bấm được ngay, để trống chỗ số dư (không hiện 0đ), ánh đèn lướt qua mặt kính thẻ số dư.
  - Chờ trong màn: cần gạt nước; quá 5 giây thì báo vẫn đang chờ. Máy bật giảm chuyển động thì đứng yên.
- **App Nhân viên theo vai trò (2026-12-22):** trang `08 · Nhân viên` chia khu Nhân viên xe (nền xanh, tuyến, xe, lương theo chuyến), Thu ngân (nền sáng, quầy, bàn giao, lương theo giờ), Kiêm hai vai trò (đổi kiểu theo vai trò của từng ca). Đây là app duy nhất có nhiều vai trò.
- **Phiên theo đơn vị:** component `Thẻ phiên làm việc` cho biết ai, vai trò, đơn vị, máy; dùng ở POS (A2), Quầy (U1), App Nhân viên (R13, R14). Màn sai đơn vị: A5, U6, R15, AG10. Quy tắc: [08-security](../08-security/README.md).
- **Prototype:** mỗi trang app bấm Present rồi chọn flow (Web Admin có 4 flow theo người dùng). Màn chỉ hiện khi có tình huống thì mở bằng phím số, vì giao diện thật không có nút cho chúng:
  - POS, ở B1 hoặc B2: phím 1–5 ra C1–C5, phím 6 ra E1; ở A1: phím 4 ra A4, phím 5 ra A5. Web: ở AG2 phím 2, 3, 4 vào IT, Trung tâm, Admin; ở AG1 phím 9, 0 ra AG9, AG11. Quầy: U5 phím 5 ra U6. Bấm nhãn Online/Offline để đổi B1 và B2.
  - Hành khách: H1 phím 1, 2 ra J1, J2; H2 phím 3, 4 ra J3, J4; G2 phím 4 ra G4; H4 bấm vòng đếm ra J5.
  - Khung thêm 2026-12-22: G5, G6 (eKYC), M4, M5 (chưa đăng nhập), N6, N7; V4–V7; B6; AA19, AA20; AB21–AB25 (đơn vị vận tải); AD13–AD16 (xe); AE14–AE16 (nhận tiền); AF10, AF11. Mở bằng phím: V1 phím 6 ra V6; AE2 phím 5 ra AE14; AD14 phím 5 ra AD15; AB22 phím 5 ra AB23; AF4 phím 9 ra AF11.
  - Khung thêm lần hai 2026-12-22: A6, A7, B7, B8, D6, E4, F5 (POS); P6 (đầu đọc); U7, U8, W5 (quầy); H6, J6, J7, K5, K6 (hành khách); AB26, AB27, AE17, AE18, AF12 (web). Nằm ở hàng cuối mỗi khu (web: cuối hàng của mục menu); **chưa nối prototype**.
  - Đầu đọc, ở P2: phím 1–5 ra Q1–Q5, phím 6, 7 ra P4, P5.
  - Nhân viên: có flow riêng cho từng vai trò; ở R1 phím 2 vào Thu ngân (qua R14), phím 3 vào kiêm hai vai trò. Quầy: X1 phím 2 ra X2; V1 phím 3 ra X3.
- Màu kết quả quét (Xanh, Đỏ, Vàng) và mã QR không đổi theo thương hiệu. Bộ màu, font của mục "Prototype 17 màn" ở trên là bản cũ.

## Chuyển động trên Web Admin (chưa vẽ trên Figma)
Người dùng yêu cầu 2026-12-26; mã ở `web/admin/src/motion.css`. Máy bật giảm chuyển động thì đứng yên.
- Màn chờ khi mở web (người dùng yêu cầu đổi 2026-12-30): xe buýt 3D trên bục xoay đúng một vòng 360°, bắt đầu và dừng ở góc **nhìn bên hông**, giữ tối thiểu 2,2 giây; kéo ngang để tự xoay. Ảnh render sẵn từ Blender, không chạy 3D trong trình duyệt. Người dùng từng loại bản xe đứng nhìn đầu (bật đèn, trượt ngang).
- Chào mừng sau đăng nhập: xe chạy theo vạch tiến độ.
- Chờ trong màn: cần gạt nước; quá 5 giây thì báo vẫn đang tải.
- Miếng kính trượt theo mục menu; đổi màn trượt 260ms; ánh đèn lướt một lần trên tấm kính; cột biểu đồ mọc lên.

## App Hành khách: Trang chủ và phần thêm ngoài khung
Người dùng chốt 2026-12-24, chưa vẽ trên Figma. Thanh dưới giữ 5 tab.
- **Trang chủ thay khung H1** (chọn "hướng A", tham khảo Moovit, SimplyGo): nền sáng; đầu trang xanh có lời chào, chuông, "Hôm nay bạn đi đâu?" và ô tìm đường; thẻ số dư giữ mặt kính trống đồng (người dùng yêu cầu); 4 nút tròn (Mã lên xe, Mua vé, Tra tuyến, Xem giá); vé kỳ, đối tượng ưu tiên, "Tuyến của bạn", "Chuyến gần đây", "Các tuyến xe buýt". Thẻ NFC và Vé cho con vào từ Tài khoản. Trạng thái H3, J1, J2 giữ nội dung cũ.
- **Thanh cánh chim** (người dùng duyệt 2026-12-28, bản mẫu [thanh-canh-chim.html](../../demo/thanh-canh-chim.html), mã `packages/ui-mobile/src/WingBar.tsx`): kính tối, hai cánh chim Lạc dựng cao cạnh nút QR rồi buông ra mép, nút QR nằm trong chữ V. Không làm giống logo VinFast. Phần nhìn thấy cao 82dp cộng vùng vuốt, người dùng yêu cầu không chiếm chỗ hơn thanh cũ. Chỉ App Hành khách; App Nhân viên và khách chưa đăng nhập giữ thanh đặc.
- Rộng từ 600dp chia hai cột; danh sách tuyến trải cả hai cột. Máy cao dưới 740dp thì thẻ số dư thấp lại.
- **Kính mờ cho cả App Hành khách** (người dùng yêu cầu 2026-12-24; App Nhân viên đã áp, xem mục dưới; POS, Quầy chưa áp): nền `Backdrop` gồm trống đồng hơi mờ và vài quầng sáng, tấm trắng bán trong suốt (`FROSTED`). Màn đã có trống riêng (Trang chủ, mã QR, đăng nhập) thì nền không thêm trống. Ô nhập, mã QR giữ nền đặc; thanh dưới xem mục Thanh cánh chim. Không làm mờ theo thời gian thực (nặng trên Android): ảnh làm mờ một lần lúc nạp, file trống giữ nguyên. Màn bản đồ tuyến giữ nền trắng.
- Đối tượng ưu tiên (thay N5): [concession-application](../04-functions/concession-application.md).
  - Chuyển tab: miếng kính trượt theo tab, nội dung trượt và hiện dần 260ms, chỉ đổi vị trí và độ mờ (native driver); máy bật giảm chuyển động thì đứng yên.
- Tài khoản (N1): menu ở trên, bên dưới là thẻ "Hoạt động" (trạng thái, ngày kích hoạt tài khoản, điện thoại đang dùng, thông báo chưa đọc) và "Thông tin cá nhân" (đổi thứ tự 2026-12-28).

## App Nhân viên: đồng bộ cách thiết kế với App Hành khách
Người dùng yêu cầu 2026-12-24, **người dùng đã duyệt 2026-12-24**; khác khung R/S/T/TA trên Figma, chưa vẽ lại.

- Dùng chung `Backdrop`, `FROSTED`, `MessageView` (`packages/ui-mobile/src/surfaces.tsx`); thẻ kính mờ, hàng nút tròn, bảng số tuyến, thẻ kính có trống đồng.
- Điện thoại một cột, từ 600dp hai cột, nội dung không quá 960dp; biểu mẫu và chi tiết nằm trên tấm bo góc rộng tối đa 720dp.
- Khác App Hành khách vì nhu cầu nhân viên: 4 tab không có nút QR nổi; thu ngân giữ nền sáng; nút báo lỗi, xin nghỉ ngay màn đầu.
- Đổi tab thì hiện dần; không làm miếng kính trượt theo tab như App Hành khách.

| Học được | Nguồn | Áp vào màn |
|---|---|---|
| Màn đầu là ca đang chạy và ca sắp tới, chạm là mở cả tuần | [Busable](https://busable.app/platform/busable-hub) (trang quảng cáo), [Deputy](https://help.deputy.com/hc/en-au/articles/10713672481423-Work-a-shift-with-micro-scheduling) | Lịch: một thẻ ca chính có vạch thời gian đã qua; ca khác trong ngày thu gọn; thẻ "Sắp tới" |
| Tuần Thứ Hai–Chủ nhật, nổi ngày hôm nay, có số ca | Busable | Lịch tuần |
| Việc hay làm đặt ngay màn đầu, không giấu trong menu | [Connecteam đánh giá FindMyShift](https://connecteam.com/reviews/findmyshift/) (đối thủ viết) | Lịch: 4 nút tròn; giữ thanh tab dưới |
| Thông báo đổi ca, kết quả đơn phải thấy được ngay | [Connecteam](https://connecteam.com/online-employee-scheduling-apps/) (hãng tự viết) | Lịch: thẻ "Thông báo mới", chuông có số |
| Đơn nghỉ xếp theo trạng thái, nút xin mới luôn sẵn | Busable | Xin nghỉ: "Đang chờ duyệt", "Đã trả lời" |
| Báo lỗi có ngày và theo dõi được trạng thái | Busable | Báo lỗi (giữ tiến độ cũ) |
| Không để màn trống: nói rõ đang tải, lỗi hay chưa có gì, kèm nút làm tiếp | [NN/g](https://www.nngroup.com/articles/empty-state-interface-design/) | Mọi danh sách: `MessageView`, cần gạt nước khi tải |

- Lương: không tìm được nguồn đủ tin cậy; làm theo thẻ số dư của App Hành khách (một số lớn, từng ca bên dưới, luôn kèm câu tạm tính).
- Số ngày phép còn lại (Busable có) không làm: đặc tả đã loại.

## POS, App Nhân viên, App Quầy: màn ngang và kính bóng (2026-12-29)
Người dùng yêu cầu khi thử trên máy tính bảng; chưa vẽ trên Figma.
- **POS và App Nhân viên xoay được trên máy tính bảng** (cạnh ngắn từ 600dp), điện thoại vẫn khóa dọc (`mobile/plugins/with-tablet-rotation.js`). Màn ngang chia hai cột: khối nhấn bên trái, nội dung và nút bên phải. POS màn quét: camera bên trái, thông tin và nút bên phải, SOS ở cuối tách xa nút hay bấm.
- **POS, thời gian hiện kết quả:** Xanh 1,2 giây, Vàng 2,5 giây, Đỏ 5 giây (chạm là đóng), vì lượt từ chối biến mất trước khi nhân viên kịp đọc lý do hay bấm "Bán vé lẻ".
- **POS không chọn sẵn lý do ở lượt miễn vé**; mở ca sớm hơn 60 phút, ca đã qua hoặc chưa tải xong dữ liệu thì hỏi lại; chạm một trạm trên sơ đồ để nhảy thẳng tới; giữ màn sáng khi đang có chuyến. Bỏ chữ "in vé", "in phiếu" vì chưa nối máy in.
- **Thanh điều hướng tráng gương** (`packages/ui-mobile/src/GlassNav.tsx`): vẽ bằng SVG, không làm mờ thời gian thực, không dùng hình cánh chim của App Hành khách.
  - App Nhân viên: kính trong, hết bề ngang và sát đáy, mép trên cong nhẹ, nội dung cuộn chìm dần vào thanh; thu ngân dùng tông sáng. Người dùng loại bản viên kính nổi vì nội dung lọt ra dưới và hai bên khi lướt.
  - App Quầy: tấm kính bên trái. Đổi mục thì thanh và tấm nền đứng yên, miếng kính trượt, chỉ nội dung hiện dần 180ms; chưa mở ca thì bấm mục khác báo "Mở ca trước đã".
- **Chuyển tab** (App Nhân viên, App Hành khách): các tab nằm trong `src/app/(tabs)`, được giữ sẵn; nền và thanh dưới đứng yên; màn cũ tan hết rồi màn mới mới hiện, 220ms (`packages/ui-mobile/src/tabTransition.ts`). Quay lại tab thì tải ngầm, giữ nội dung cũ. Màn mở sâu để ngoài nhóm.
- **Đăng nhập App Nhân viên, App Quầy:** logo động như App Hành khách (một lần mỗi lần mở app), biểu mẫu là thẻ kính vừa nội dung, có hiện/ẩn mật khẩu, bàn phím không che ô và nút.
- App Quầy có nút Đăng xuất ở mọi màn; trước đó thu ngân đăng nhập nhầm ở màn Mở ca thì không thoát được.

## SOS (chưa vẽ trên Figma)
Người dùng yêu cầu 2026-12-24; hành vi ở [sos-incident](../04-functions/sos-incident.md).
- POS: nút đỏ "SOS, giữ 2 giây" ở màn quét và bắt đầu chuyến, có vạch chạy khi đang giữ. Màn SOS nền đỏ khi chưa gửi được.
- Web Admin: hộp thoại kèm tiếng báo; báo động đã nhận thu thành thẻ ở góc dưới phải.

## Nhập tiền và tham số giá
Người dùng yêu cầu 2026-12-24.
- Mọi ô gõ số tiền hiện dấu chấm hàng nghìn ngay khi gõ (Web Admin `MoneyInput`, app Hành khách, App Quầy).
- Màn "Giá và chính sách": tham số hiện tên và giải thích tiếng Việt (`web/admin/src/features/policies.ts`), bật/tắt chọn từ danh sách; tab Bảng giá chọn được nhóm giá, nhóm nhiều tuyến đứng đầu; nút "Thêm nhóm giá" mở form ngay trong tab ([quy tắc](../04-functions/change-approval.md)), chưa có khung Figma.

## Logo
- File: [logo/](logo/); trên Figma: trang `00b · Logo` của file khung mẫu. Trạng thái: người dùng đã chốt (2026-12-22).
- Ý tưởng: đầu xe buýt, kính trước chứa trọn mặt trống đồng Ngọc Lũ 16 vành. Trống chìm xanh trên kính, chỉ sáng màu đồng trong hình bản đồ Việt Nam, để bản đồ và trống là một khối. Không dùng mảng trắng đè lên trống (người dùng thấy không hòa hợp).
- **Không cách điệu trống đồng** (người dùng yêu cầu: họa tiết văn hóa dân tộc phải đúng). Dùng nguyên mặt trống trong `trong-dong.jpg`; chỗ quá nhỏ thì bỏ hẳn trống, không vẽ giản lược. Các bản trống vẽ phẳng đã bị người dùng loại. Đối chiếu: [Bảo tàng Lịch sử và Văn hóa, ĐHQGHN](https://ma.ussh.vnu.edu.vn/vi/nghien-cuu/trong-dong/trong-dong-ngoc-lu-27.html).
- Khi chỉnh phải giữ đủ các đảo: Hoàng Sa, Trường Sa, Phú Quốc, Côn Đảo, Phú Quý, Lý Sơn, đảo vịnh Bắc Bộ.
- Chọn bản: `logo-chinh.png` từ 96px; `logo-nho.svg` dưới 96px; `logo-mot-mau.svg` cho máy in nhiệt (hai bản này không có trống). Mặt trống rời: `trong-dong.jpg`, `trong-dong-nen-trong-suot.png`.
- Nguồn họa tiết: vành hình học dựng theo tư liệu, số chim và hươu theo tư liệu bảo tàng; dáng người, hươu, chim lấy từ ảnh người dùng gửi, chưa rõ nguồn và bản quyền ảnh, cần xác nhận trước khi dùng thương mại.
- **Nền đặt logo:** không đặt trên xanh `#075B3C` vì trùng màu thân xe. Trên menu xanh thì lót ô ngà; màn đăng nhập và bìa dùng nền `#06281C`.
- Màu: `#075B3C`, `#06281C`, `#E9B44C`, `#FFF9EC`, `#13241B`. Chữ TicketBus: Barlow Bold.
- **Logo động trên Web Admin (người dùng duyệt 2026-12-27):** ngoại lệ của quy tắc "không xoay" ở màn chờ, chỉ dùng cho màn đăng nhập (từ 2026-12-28 gồm cả App Hành khách, ảnh tách lớp ở `packages/ui-mobile/assets/logo-lop/`; đổi logo thì phải tách lại từ `web/admin/src/components/logoPaths.ts`). Trống vẫn là ảnh gốc, chỉ được xoay đúng một vòng; bản đồ và đảo đứng yên.
  - Mở trang: xe vào bến, trống xoay, bản đồ sáng từ Bắc vào Nam, nháy đèn pha hai cái. Mỗi lần tải trang chạy một lần.
  - Chờ đăng nhập: đèn chớp theo nhịp trống, vành sáng lan từ ngôi sao; dừng khi con trỏ vào thẻ đăng nhập. Không chớp quá 3 lần mỗi giây.
  - Menu: logo nhỏ chỉ động khi rê chuột. Máy bật giảm chuyển động thì tất cả đứng yên.
- **Icon app và favicon (người dùng chọn 2026-12-29, hướng 3 trong [icon-app.html](../../demo/icon-app.html)):** cận cảnh kính trước viền đồng, không phải logo thu nhỏ nên được dùng nền `#075B3C`. Không có trống đồng.
  - Màu kính và hình phân biệt app: Hành khách kính ngà, bản đồ đủ đảo; Soát vé kính `#06281C`, khung quét; Quầy kính `#E9B44C`, tấm vé; Nhân viên kính `#D3E5DA`, người đội mũ. Favicon Web Admin để kính trống cho rõ ở 16px.
  - Bản gốc SVG ở [logo/icon-app/](logo/icon-app/). Sửa thì xuất lại bằng `rsvg-convert -w 1024 -h 1024` vào `mobile/<app>/assets/icon*.png` rồi build lại app. Phần chính phải nằm trong vòng tròn an toàn 66/108 của Android.

## Tài nguyên đã xuất từ Figma (2026-12-22)
| Thứ | Ở đâu | Ghi chú |
|---|---|---|
| Logo | [logo/](logo/) | thêm `logo-chinh-512.png`, `logo-chinh-192.png` cho app và web; bản 1800px giữ để in |
| Icon app, favicon | [logo/icon-app/](logo/icon-app/) | không lấy từ Figma; quy tắc ở mục Logo |
| 37 icon | [icon/](icon/) | SVG 24×24, nét 1,9; màu theo `currentColor` |
| Trống đồng chìm xanh | [hinh/trong-dong-chim-xanh.png](hinh/trong-dong-chim-xanh.png) | nền của mặt kính |
| Bản đồ tuyến | [hinh/ban-do-tuyen.svg](hinh/ban-do-tuyen.svg) | minh họa, phải ghi "© OpenStreetMap contributors" |
| Màu, chữ, khoảng cách, bo góc | [tokens.json](tokens.json), [tokens.css](tokens.css) | lấy từ biến màu, component và trang `02 · Foundations`; Figma đổi thì xuất lại |

Font tải riêng: Be Vietnam Pro, Saira SemiCondensed, Barlow. Mã QR trên Figma chỉ là hình minh họa, không xuất.

## Demo Figma Make
- File: [Demo Bốn Giao Diện Vận Hành Bus](https://www.figma.com/make/27tZ8Sk1f9pk8Hcikf6Ava) (React chạy trong trình duyệt). Trang chủ chọn app; hash `#pos`, `#exit` (đầu đọc cửa ra), `#customer`, `#counter`, `#admin`.
- Mỗi app có hộp "Giả lập" (mất mạng, GPS, các kết quả quét). Tài khoản demo: `soatve.08` (đồng giá), `soatve.150` (tuyến theo số trạm).
- Chỉ mô phỏng phía client: ghép lượt lên/xuống, đồng bộ, hoàn tiền không nối server; POS và đầu đọc không đọc trạng thái của nhau.
- Có thêm so với docs (chưa chốt): lý do "Người cao tuổi từ 60" trong lượt thủ công. Lịch trình chuyến dự kiến trên POS đã chốt ([timetable-dispatch](../04-functions/timetable-dispatch.md)). Xem câu hỏi mở ở handoff `2026-12-21-pos-route-exit-reader.md`.

## Cần làm
- TODO: bấm thử toàn bộ flow bằng Present và chỉnh theo góp ý.
- TODO: đo tương phản (WCAG AA) và thử ngoài nắng, vì nền xanh đậm là rủi ro chính của hướng "Kính trước".
- **Tổng quan Admin (2026-12-27, khác khung Figma AA1):** mở trang ưu tiên khối "Cần xử lý" (5 ô: Báo động SOS, Chờ duyệt, Tài khoản chờ xác nhận, Ca lệch tiền, Lượt nghi vấn — ô bằng 0 làm mờ nhưng giữ vị trí), tiếp theo là số liệu hôm nay (doanh thu kèm so sánh phần thu qua ví cùng giờ, tách riêng "Nợ chưa thu" cộng dồn đến nay), biểu đồ lượt khách theo giờ, và hai bảng theo đơn vị / 5 tuyến nhiều lượt nhất. Mục tiêu là người quản trị thấy việc cần xử lý trước khi đọc số liệu; khung hẹp ẩn hình trống đồng để không đè chữ. Không đổi trang Tổng quan của Trung tâm và đơn vị.
- TODO: H1, H2, B1, B2 còn là hình rời, chưa dùng component.

## File con

- [tuong-phan-wcag.md](tuong-phan-wcag.md): kết quả đo tương phản WCAG 2.1 (`NFR-UX-02`) cho bảng màu `packages/tokens`.
