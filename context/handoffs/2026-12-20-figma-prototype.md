## Prototype Figma 17 màn hình
- Ngày: 2026-12-20 · Gói: P12 (liên quan P07–P10) · Công cụ: Claude Code + Figma MCP · Trạng thái: chờ review

### Kết quả
- Tạo file Figma mới, gồm 17 màn hình, 4 khung kết quả quét của POS, token và component dùng chung, cùng 67 tương tác prototype. Link và cách dùng: `docs/07-ui-ux/README.md` mục "Prototype 17 màn".

### Quyết định và lý do
- Người dùng chọn làm đủ 17 màn và tạo file mới. Không tạo được team Figma mới qua MCP nên file đặt ở team "Khoa Project" (ghế Full), muốn thì kéo sang team khác.
- POS offline cho kết quả Xanh "Đã ghi nhận", không hiện giá, theo `docs/00-architecture/online-offline.md` mục "Ghi nhận khi offline".
- Màn quét có nút "Giả lập", chỉ dùng để demo prototype, tương ứng nút giả lập chạm thẻ ghi trong online-offline.md.

### Kiểm tra
- Đã chụp màn hình từng màn qua Figma MCP và sửa các chỗ tràn hoặc cắt chữ. Đã đọc lại tương tác mẫu; 67 tương tác đã tạo, không thiếu node đích.

### Còn lại, rủi ro, câu hỏi mở
- Chưa review với người dùng; xem TODO trong `docs/07-ui-ux/README.md`.
- Icon hiện đang dùng chữ và khối màu, chưa có bộ icon riêng.

## Làm lại giao diện prototype theo frontend-design
- Ngày: 2026-12-20 · Gói: P12 · Công cụ: Claude Code + Figma MCP · Trạng thái: chờ review

### Kết quả
- Người dùng chê bản đầu thô. Đã dựng lại cả 17 màn và 4 trạng thái quét theo hướng biển báo xe buýt. Hướng thiết kế và token ở `docs/07-ui-ux/README.md`.
- Bản cũ đã xóa khỏi file; xem lại được trong Version history của Figma.

### Quyết định và lý do
- Bỏ kiểu thẻ bo góc xếp chồng và các chuỗi "A · B · C" trong chữ, vì đó là dấu hiệu của giao diện làm theo khuôn.
- POS dùng nền tối, kết quả quét chiếm cả màn hình để nhìn từ xa trên xe.

### Kiểm tra
- Đã chụp từng màn qua Figma MCP và sửa chỗ tràn, mất dấu. Đã tạo 67 tương tác; đọc lại 2 tương tác mẫu thấy đúng. Chưa chạy thử bằng Present.

### Còn lại, rủi ro, câu hỏi mở
- Lỗi đã gặp: xóa node bằng `page.children` lúc trang chưa tải hết chỉ xóa được một phần. Sau khi dọn phải liệt kê lại trang để kiểm tra.

## Phác lại UI theo đặc tả mới, lần lượt từng app
- Ngày: 2026-12-22 · Gói: P12, P08 · Công cụ: Claude Code + Figma MCP · Trạng thái: POS tạm xong, các phần còn lại chờ góp ý

### Kết quả
- File và mã màn: `docs/07-ui-ux/README.md` mục "Giao diện hiện hành". Bản cũ ở trang `99 · Bản cũ`.

### Quyết định và lý do
- Kiểu phác: khung trên nền xanh đậm, tô theo màu logo, mỗi màn một mã, ghi chú dưới màn; người dùng góp ý xong app này mới sang app khác.
- POS, người dùng chốt: màn quét chỉ có 2 nút "Bán vé lẻ" và "Lượt thủ công", còn "Kết thúc chuyến" và "Kết ca" nằm trong menu; bỏ mã kích hoạt máy (đặc tả 8.19, thay phần mã kích hoạt trong `2026-12-22-roles.md`); bỏ đối chiếu CCCD; phiếu kết ca không in số tiền (`docs/04-functions/shift-reconciliation.md`, màn F4).
- POS, đề xuất đã vẽ, người dùng chưa phản hồi riêng: bán nhiều vé một lần và tính tiền thối; dải "vừa quét" giữ nút "+ Trẻ em"; nút "Bán vé lẻ" trên khung Đỏ; khách kế quét được khi khung kết quả còn hiện.

### Còn lại, rủi ro, câu hỏi mở
- Trẻ từ 6 đến dưới 16 tuổi trả tiền mặt: chưa chốt giá (đề xuất bằng đồng giá trẻ em).

### App Hành khách: bản phác 1 (2026-12-22), chờ góp ý
- File key `XssakBYje1HdOi2Yp0UaGt`, trang `04 · Hành khách` (id `1:4`), khung id `25:2`: 29 khung, mã G1 đến N5 (chữ tiếp theo POS, bỏ chữ I). POS ở trang id `1:5`, khung id `13:3`.
- Bố cục để vẽ tiếp app khác: cột x = 80 + 440·i, hàng y = 220 + 1180·r, nhãn mã ở y + 88, màn 360×800 ở y + 120, ghi chú ở y + 936. Font Be Vietnam Pro; ký tự ✓ và → không hiện trong font này, vẽ bằng SVG.
- Đề xuất đã vẽ, chưa chốt: đăng nhập bằng số điện thoại và OTP, không mật khẩu; nút mã QR ở giữa thanh dưới; hỏi độ đông ngay ở màn hoàn tiền.
- Người dùng chốt giữ thẻ NFC cho ai cần; người cao tuổi dùng CCCD; trẻ nhỏ miễn phí hay không là do cấu hình (khớp đặc tả mục 5, 8.21, không phải sửa docs).
- Câu hỏi mở: trẻ từ 6 đến dưới 16 tuổi. Người dùng nói phụ huynh có thể đăng ký thẻ NFC cho con, hoặc con có điện thoại riêng; chưa trả lời có bỏ mã QR in hay không. Nếu bỏ thì sửa `age-verification.md`, đặc tả 8.21, màn N3, N4 và C2. Tài khoản của con cần bỏ qua eKYC vì gắn với phụ huynh.

### Đầu đọc cửa ra và App Nhân viên: bản phác 1 (2026-12-22), chờ góp ý
- Đầu đọc: trang `05 · Đầu đọc cửa ra` (id `1:6`), khung `30:2`, 10 khung P1–Q5. App Nhân viên: trang `08 · Nhân viên` (id `30:130`), khung `30:131`, 13 khung R1–T5.
- Đề xuất thêm, chưa có trong đặc tả: đầu đọc báo "Chưa đọc được mã, quẹt lại" (Q5) khi QR hết hạn hoặc thẻ hỏng; `scan-ticket.md` chưa nêu trường hợp này.

### App Quầy và Web Admin: bản phác 1 (2026-12-22), chờ góp ý
- App Quầy: trang `06 · Quầy` (id `1:7`), khung `31:2`, 14 khung U1–X3, 1024×768. Web Admin: trang `07 · Web Admin` (id `1:8`), khung `32:2`, 19 khung AA1–AE3, 1440×900, chia theo Admin, Quản lý Trung tâm, Quản lý đơn vị.
- Dữ liệu mẫu dùng chung giữa các màn, sửa thì giữ khớp: Đơn vị A chạy tuyến 08, 53, 150; Đơn vị B chạy 01, 19.
- Phác xong cả 6 phần (POS, đầu đọc cửa ra, Hành khách, Nhân viên, Quầy, Web Admin). Tiếp theo: sửa theo góp ý, chốt màu và chữ, rồi mới làm giao diện hoàn chỉnh và nối prototype.

### Logo (2026-12-22), đã chốt
- Ý tưởng, file, quy tắc dùng: `docs/07-ui-ux/README.md` mục "Logo". Trên Figma là component `Logo/Chính`, `Logo/Nhỏ`, `Logo/Một màu` ở trang `00b · Logo`; đổi component là trang bìa đổi theo.
- Đã áp màu và logo cho toàn bộ trang của file khung mẫu. Chưa làm: gắn các màn vào component và biến màu, nối prototype.

### Hai hướng giao diện (2026-12-22), chờ chọn
- Trang `09 · Hướng thiết kế` (id `63:13`): khung A `65:13`, khung B `67:29`. Được/mất ghi ngay dưới mỗi hướng. Đề xuất: lấy B làm nền chung, dùng kính và trống đồng của A cho màn đăng nhập, màn chờ, bìa.
- Người dùng yêu cầu làm lại toàn bộ giao diện, nên thêm AA1 (Web Admin) vào bộ màn đại diện.
- Hình dùng lại là component ở bên trái trang: trống đồng nguyên màu, trống chìm xanh (nguyên ảnh, chỉ phủ màu như logo), bản đồ tuyến vẽ từ `data/processed/routes.json` (phải giữ dòng "© OpenStreetMap contributors"), mã QR minh họa.
- 8 màn này dựng để so sánh: màu đã gắn biến, nhưng nút, biển số tuyến, thanh dưới chưa là component. Chọn xong thì tạo component trước rồi mới áp cho màn khác.
- Lỗi đã gặp: `setBoundVariableForPaint` làm mất độ trong suốt của màu; đặt `opacity` lên lớp thay vì lên màu.

### Áp hướng "Kính trước" cho toàn bộ giao diện (2026-12-22), chờ góp ý
- Người dùng chọn hướng A, thay đề xuất hướng B ở mục trên. Quy tắc và nơi xem: `docs/07-ui-ux/README.md` mục "Giao diện hiện hành".
- Khung bảng mới: POS `75:556`, Hành khách `77:14`, Đầu đọc `76:493`, Nhân viên `78:14`, Quầy `78:690`, Web Admin `79:1039`; component `73:13`.
- Đổi so với bản phác: B4 ghi tên Trần Văn B thay Nguyễn Văn A, cho khớp F4 và R2. Chức năng giữ nguyên.
- H1, H2, B1, B2, AA1 chép từ trang hướng thiết kế nên bên trong phần lớn còn là hình rời; các màn khác đã dùng component nút, ô nhập, nhãn, bảng số, menu. Mặt kính chưa là component.
- Chưa làm: nối prototype, đo tương phản WCAG, thử ngoài nắng (rủi ro chính của nền xanh đậm).
- Lỗi đã gặp: khung auto-layout rỗng mặc định cao 100px, làm dòng bảng bị giãn.

### Nối prototype và xóa bản phác cũ (2026-12-22)
- Cách bấm thử và bảng phím: `docs/07-ui-ux/README.md` mục "Giao diện hiện hành".
- Các bảng đã đổi từ khung sang section vì đích prototype phải là khung cấp ngoài cùng; id bảng mới: POS `83:303`, Hành khách `84:568`, Đầu đọc `82:217`, Nhân viên `84:942`, Quầy `84:1588`, Web Admin `84:3015` (thay id ở mục trên). Id từng màn giữ nguyên.
- Người dùng duyệt bản mới và cho xóa bản phác cũ ở 6 trang app. Chưa xóa: trang `99 · Bản cũ`, khung "Component bản phác (cũ)" ở trang `03`, hướng B ở trang `09`. Trang `09` chứa component trống đồng, mã QR và bản đồ mà các màn đang dùng, không được xóa cả trang.
- Lối vào đã thêm theo ý người dùng: chuông ở R2 mở R5, nút "Thêm con" ở N3 mở N4.
- Chưa có màn đích nên chưa nối: Tài khoản (Nhân viên), Đồng bộ (POS), Thông báo và Trợ giúp (Hành khách), Tổng quan của hai vai trò Quản lý, Báo cáo và Nhật ký của Admin.
- Đã đọc lại: mọi đích đều tồn tại. Chưa bấm thử bằng Present.

### Màn cấp tài khoản và chọn vai trò (2026-12-22), chờ góp ý
- Thêm vào Web Admin: AA5 Thêm tài khoản quản lý, AD5 Thêm nhân viên, AD6 Sửa vai trò nhân viên; đã nối từ AA4, AD4. Nằm trong màn "Nhân viên & phân ca" của đặc tả, không tính là màn mới.
- Quyền đi theo vai trò và phạm vi, không có công tắc từng quyền lẻ; nội dung lấy từ `docs/03-rbac/README.md`.
- Chưa vẽ: sửa tài khoản cấp quản lý (AA4 chưa có nút mở từng dòng).

### Vai trò IT đơn vị và sửa logo bị chìm (2026-12-22), chờ góp ý
- Quyết định: đặc tả 8.22; quy tắc nền logo: `docs/07-ui-ux/README.md` mục "Logo".
- Web Admin thêm nhóm AF (AF1–AF6); AD5, AD6 đổi mã thành AF4, AF5. AD4 và AE1 còn là bản xem của Quản lý đơn vị. App Nhân viên thêm TA1–TA3.
- Người dùng chốt thêm vai trò; quy tắc "đổi số điện thoại phải có Quản lý đơn vị xác nhận" là đề xuất thêm khi thiết kế, đã báo người dùng.
- Đã vẽ bổ sung: AD5 Xem nhân viên (xác nhận đổi số điện thoại), AD6 Khóa khẩn cấp, AA6 Sửa tài khoản quản lý, TA4 Đổi mật khẩu. Mã AD5, AD6 nay là hai màn này, không phải màn thêm nhân viên cũ.
- Chưa sửa theo vai trò mới: PDF đề xuất, demo Make (đều là bản cũ).

### Rà tài liệu theo giao diện và vai trò mới (2026-12-22)
- Trạng thái: xong. Việc còn mở về giao diện nằm ở `docs/07-ui-ux/README.md` mục "Cần làm".
- Có trong thiết kế nhưng đặc tả chưa ghi, cần người dùng chốt: đầu đọc cửa ra báo "Chưa đọc được mã, quẹt lại" (Q5); khách đăng nhập bằng số điện thoại và OTP, không mật khẩu (G1, G2).
