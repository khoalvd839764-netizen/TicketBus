# UI/UX

Trạng thái: đặc tả 28 màn hình, đã vẽ đủ (2026-12-22). Giao diện mới (hướng "Kính trước") đã áp cho cả 6 phần và nối prototype, xem mục "Giao diện hiện hành"; prototype 17 màn và demo Figma Make là bản cũ.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 4](../00-dac-ta-tong-quan.md).

## Tóm tắt
- Số màn từng app: xem đặc tả mục 4 (link ở trên).
- App Quầy hiện trạng thái NFC (đang bật / tắt / có thẻ áp vào).
- Màn hình quét: Xanh/Đỏ/Vàng ("Đã quẹt", đặc tả 8.10) + âm thanh, hiện trạng thái Online/Offline, nút bán vé lẻ (in biên lai) / lượt thủ công.
- Màn tìm đường và dải "khách xuống" trên POS **chưa có khung Figma**: dựng theo component sẵn có, không cần chờ vẽ (2026-12-24).
- Bản đồ dùng Leaflet, tile MapTiler, dự phòng tile OSM. Demo hiện có: `demo/index.html`, `demo/all-routes.html`, `demo/metro.html`.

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
- Góp ý theo mã khung. Một màn trong đặc tả gồm nhiều khung (trạng thái), nên 246 khung ứng với 28 màn (POS 28, Hành khách 35, đầu đọc 10, Nhân viên 42, Quầy 20, Web Admin 111).
- Đã áp nhận diện theo logo cho mọi trang (2026-12-22). Bảng màu, chữ, quy tắc: trang `02 · Foundations` và biến màu Figma, collection `TicketBus`.
- **Giao diện hiện hành: hướng "Kính trước"** (người dùng chọn 2026-12-22), đã áp cho mọi khung. Bản phác cũ đã xóa, xem lại bằng Version history của Figma, bản "Trước khi xóa bản phác cũ".
  - Ý tưởng: mỗi màn là đầu xe buýt trong logo. Thân xanh, một mặt kính viền đồng chứa điều quan trọng nhất, phần nhiều chữ nằm trên tấm ngà.
  - Quy tắc màu, chữ, bo góc: trang `02 · Foundations`. Component: trang `03 · Components`.
  - Trang `09 · Hướng thiết kế` giữ 2 hướng đã so sánh; hướng B "Đường tuyến" không dùng.
- **Phân biệt vai trò trên Web Admin (2026-12-22):** Admin nền menu `#06281C`, Quản lý Trung tâm nền `#075B3C`, Quản lý đơn vị và IT đơn vị nền sáng; dưới logo có nhãn vai trò và phạm vi. Không cho mỗi vai trò một màu riêng, vì Xanh, Đỏ, Vàng dành cho kết quả quét.
  - Mục chỉ được xem nằm trong nhóm "Chỉ xem" ở cuối menu; trên màn có component `Dải chỉ xem` ghi ai là người sửa được.
  - Trang `07 · Web Admin` chia 4 khu theo vai trò; mỗi hàng là một mục menu, màn bên trong mục đó nằm cùng hàng. Không vẽ, không liệt kê màn mà vai trò không dùng (người dùng yêu cầu).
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

## Logo
- File: [logo/](logo/); trên Figma: trang `00b · Logo` của file khung mẫu. Trạng thái: người dùng đã chốt (2026-12-22).
- Ý tưởng: đầu xe buýt, kính trước chứa trọn mặt trống đồng Ngọc Lũ 16 vành. Trống chìm xanh trên kính, chỉ sáng màu đồng trong hình bản đồ Việt Nam, để bản đồ và trống là một khối. Không dùng mảng trắng đè lên trống (người dùng thấy không hòa hợp).
- **Không cách điệu trống đồng** (người dùng yêu cầu: họa tiết văn hóa dân tộc phải đúng). Dùng nguyên mặt trống trong `trong-dong.jpg`; chỗ quá nhỏ thì bỏ hẳn trống, không vẽ giản lược. Các bản trống vẽ phẳng đã bị người dùng loại. Đối chiếu: [Bảo tàng Lịch sử và Văn hóa, ĐHQGHN](https://ma.ussh.vnu.edu.vn/vi/nghien-cuu/trong-dong/trong-dong-ngoc-lu-27.html).
- Khi chỉnh phải giữ đủ các đảo: Hoàng Sa, Trường Sa, Phú Quốc, Côn Đảo, Phú Quý, Lý Sơn, đảo vịnh Bắc Bộ.
- Chọn bản: `logo-chinh.png` từ 96px; `logo-nho.svg` dưới 96px và biểu tượng app; `logo-mot-mau.svg` cho máy in nhiệt (hai bản này không có trống). Mặt trống rời: `trong-dong.jpg`, `trong-dong-nen-trong-suot.png`.
- Nguồn họa tiết: vành hình học dựng theo tư liệu, số chim và hươu theo tư liệu bảo tàng; dáng người, hươu, chim lấy từ ảnh người dùng gửi, chưa rõ nguồn và bản quyền ảnh, cần xác nhận trước khi dùng thương mại.
- **Nền đặt logo:** không đặt trên xanh `#075B3C` vì trùng màu thân xe. Trên menu xanh thì lót ô ngà; màn đăng nhập và bìa dùng nền `#06281C`.
- Màu: `#075B3C`, `#06281C`, `#E9B44C`, `#FFF9EC`, `#13241B`. Chữ TicketBus: Barlow Bold.

## Tài nguyên đã xuất từ Figma (2026-12-22)
| Thứ | Ở đâu | Ghi chú |
|---|---|---|
| Logo | [logo/](logo/) | thêm `logo-chinh-512.png`, `logo-chinh-192.png` cho app và web; bản 1800px giữ để in |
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
- TODO: H1, H2, B1, B2, AA1 phần lớn còn là hình rời, chưa dùng component.

## File con

- [tuong-phan-wcag.md](tuong-phan-wcag.md): kết quả đo tương phản WCAG 2.1 (`NFR15`) cho bảng màu `packages/tokens`.
