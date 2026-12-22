# Ghi chú chỉnh Figma

File: [TicketBus – UI/UX Template](https://www.figma.com/design/XssakBYje1HdOi2Yp0UaGt). Ghi ngày 2026-12-22, làm xong mục nào thì đánh dấu mục đó. **Đã vẽ xong ngày 2026-12-22**, còn 2 việc kiểm ở mục 4 và phần thêm ở mục 5 đến 9. Mã khung mới: `docs/07-ui-ux/README.md`.

Vì sao phải chỉnh: quyền vừa chốt lại (`docs/03-rbac/README.md` mục "Quy tắc") và thêm phần đơn vị vận tải, xe. Giữ kiểu "Kính trước", dùng component có sẵn ở trang `03 · Components`.

## 1. Sửa theo quyền mới (làm trước)

### App Hành khách (trang `04 · Hành khách`)
- [x] **G1 Nhập số điện thoại:** thêm nút phụ "Xem tuyến và giá", mở M1 không cần đăng nhập.
- [x] **M1, M2, M3 bản chưa đăng nhập:** thanh dưới chỉ còn Tuyến và Đăng nhập. M3 bỏ dòng "Ưu đãi của bạn"; nút "Mở mã lên xe" đổi thành "Đăng nhập để đi xe".
- [x] **M1, M2:** chữ "Độ đông lúc này" đổi thành "Độ đông ước tính".
- [x] **L3 Báo trừ tiền sai:** cho chọn thêm lượt khác cùng lý do (AA10 đang có khiếu nại 8 lượt).

### App Quầy (trang `06 · Quầy`)
- [x] **V1 Chờ khách:** thêm bước chọn lý do: Nạp tiền, Làm hoặc đổi thẻ, Báo mất, Trả thẻ, Hồ sơ ưu đãi, Khiếu nại. Chọn xong mới tìm khách.
- [x] **V1, cách tìm:** chạm thẻ, quét QR trên app khách, quét CCCD, nhập mã khiếu nại. Mất thẻ hoặc thẻ hỏng thì nhập số điện thoại.
- [x] **Khung mới, nhập OTP:** hiện sau khi tìm bằng số điện thoại (dùng lại ô OTP ở W2). Lý do Nạp tiền thì bỏ qua OTP, chỉ hiện tên rút gọn.
- [x] **V2 Thông tin khách:** hiện đủ số điện thoại thay cho `09xx xxx 456`. Ẩn "Chuyến gần nhất"; chỉ hiện khi lý do là Khiếu nại.
- [x] **V2:** thêm dòng nhỏ "Lần tra cứu này được ghi nhật ký".
- [x] **Khung mới, tự thao tác:** thu ngân mở tài khoản của chính mình thì báo "Không thao tác trên tài khoản của bạn. Nhờ thu ngân khác hoặc dùng App Hành khách".
- [x] **U6 Sai đơn vị:** đổi câu thành "Bạn vừa chuyển đơn vị? Đơn vị cũ phải cho nghỉ, rồi IT đơn vị mới thêm bạn vào".

### Web Admin (trang `07 · Web Admin`)
- [x] **AA4 Tài khoản quản lý:** thêm trạng thái "Chờ Admin thứ hai" và nút "Xác nhận". Người tạo thì nút bị khóa.
- [x] **AA5 Thêm tài khoản quản lý:** chọn Admin hoặc Quản lý Trung tâm thì nút đổi thành "Gửi Admin khác xác nhận".
- [x] **AA4, AA6:** đơn vị còn dưới 2 Quản lý đơn vị thì hiện cảnh báo "Cần thêm một Quản lý đơn vị".
- [x] **AC1, AC2, AC3, AC6, AC7, AC9 (Quản lý Trung tâm):** cạnh số bị che thêm nút hình mắt để hiện đủ số.
- [x] **AE2 Đối soát ca:** thêm trạng thái người đang xem chính là người nhận tiền: khóa phần xử lý, ghi "Quản lý khác của đơn vị phải xử lý ca này".
- [x] **AF5 Sửa vai trò nhân viên:** thêm nút "Cho nghỉ việc".
- [x] **Khung mới, xác nhận cho nghỉ:** liệt kê điều kiện: không còn ca mở, tiền ca đã đối soát, đã đăng xuất khỏi máy. Còn vướng thì khóa nút và gợi ý "Khóa tài khoản trước".
- [x] **AF4 Thêm nhân viên:** thêm lỗi "Số này đang thuộc đơn vị khác".

## 2. Đơn vị vận tải và xe (vẽ mới, trang `07 · Web Admin`)

Quy tắc: `docs/04-functions/company-onboarding.md`.

### Khu Quản lý Trung tâm, mục "Đơn vị vận tải" (nối với AB6–AB9)
- [x] **Danh sách đơn vị:** tên, số tuyến, số xe, ngày hết hợp đồng, trạng thái (Chờ đủ điều kiện, Hoạt động, Tạm ngừng, Chấm dứt). Nút "Thêm đơn vị". Hợp đồng còn dưới 90 ngày thì có nhãn nhắc.
- [x] **Lập hồ sơ:** 3 phần. Công ty: tên, mã số doanh nghiệp, địa chỉ, người đại diện. Giấy phép: số, ngày cấp, nơi cấp, ảnh chụp, có loại hình xe buýt. Hợp đồng: số, đấu thầu hoặc đặt hàng, số quyết định, ngày bắt đầu, ngày kết thúc, các tuyến. Nút "Lưu nháp", "Gửi Admin duyệt".
- [x] **Hồ sơ, trạng thái lỗi:** tuyến đang thuộc đơn vị khác trong khoảng ngày đó; mã số doanh nghiệp đã có.
- [x] **Chi tiết đơn vị:** thông tin, hợp đồng, và danh sách điều kiện: đã duyệt, đủ 2 Quản lý đơn vị, có IT, có xe còn hạn phù hiệu, tới ngày hợp đồng. Mục nào thiếu thì đánh dấu.
- [x] **Tạm ngừng:** hộp xác nhận, lý do bắt buộc, ghi "Ca đang chạy vẫn chạy hết và nộp tiền bình thường".

### Khu Admin
- [x] **AA2 Chờ duyệt:** thêm dòng loại "Đơn vị vận tải".
- [x] **Duyệt hồ sơ đơn vị:** kiểu AA9; hiện giấy phép, hợp đồng, tuyến sẽ giao. Duyệt xong gợi ý "Tạo tài khoản cho đơn vị" (mở AA5).
- [x] **AB10:** bỏ ô "Đơn vị khai thác", vì giao tuyến nay đi theo hợp đồng.
- [x] **AA2, AA8, AA16:** dòng "Giao tuyến 19" đổi loại từ Tuyến thành "Đơn vị vận tải".

### Khu Quản lý đơn vị, mục mới "Xe"
- [x] **Menu bên của Quản lý đơn vị:** thêm mục "Xe", đặt sau "Nhân viên"; sửa ở component menu để mọi khung AD, AE đổi theo.
- [x] **Danh sách xe:** biển số, số chỗ, số phù hiệu, hạn phù hiệu, có đầu đọc cửa ra hay không, tình trạng (Còn hạn, Sắp hết hạn, Hết hạn, Ngừng dùng). Nút "Thêm xe". Dòng đầu trang: tổng số xe, số xe sắp hết hạn.
- [x] **Thêm xe, sửa xe:** biển số, số chỗ, số phù hiệu, ngày hết hạn.
- [x] **Thêm xe, trạng thái lỗi:** "Biển số này đã có trong hệ thống"; "Phù hiệu đã hết hạn".
- [x] **Ngừng dùng xe:** hộp xác nhận, hiện các ca sắp tới đang dùng xe này để đổi xe.
- [x] **AD2, AD9, AD1:** chọn xe từ danh sách; xe hết hạn phù hiệu thì mờ, không chọn được, ghi lý do.
- [x] **AD7 Tổng quan đơn vị:** thêm việc cần làm "Xe 51B-123.45 còn 12 ngày hết hạn phù hiệu".

### Khu IT đơn vị
- [x] **Danh sách xe chỉ xem:** không cần khung riêng. Ở P1 (đầu đọc cửa ra) lấy xe từ danh sách này.

## 3. Màn còn thiếu khác
- [x] **Web Admin, sau AE6:** ô nhập tiền đếm được, rồi kết quả khớp hoặc lệch. Không hiện số phải nộp trước khi nhập (tham khảo U2, U3).
- [x] **AB1 hoặc AB10:** bật, tắt cách xác nhận xuống xe theo từng tuyến.
- [x] **Hành khách:** màn Thông báo và màn Trợ giúp (mở từ N1).
- [x] **Hành khách, sau G3:** bước chụp mặt sau CCCD và chụp khuôn mặt.
- [x] **POS:** màn Đồng bộ (mở từ B4).

## 4. Kiểm lại sau khi sửa
- [x] Nối prototype cho nút và khung mới.
- [ ] Bấm thử toàn bộ bằng Present.
- [ ] Đo tương phản chữ và nền, thử đọc ngoài nắng.
- [x] Cập nhật mục "Cần làm" ở `docs/07-ui-ux/README.md`.

## 5. Duyệt máy mới (thêm 2026-12-22, đã vẽ; mã khung ở docs/07-ui-ux/README.md)

Quy tắc: `docs/04-functions/device-enrollment.md`.
- [x] **POS và Quầy, khung mới "Máy chờ duyệt":** tên người đăng nhập, loại máy, mã 6 ký tự cỡ lớn, câu "Nhờ IT đơn vị duyệt máy này". Thêm trạng thái "Máy này không được duyệt".
- [x] **AF6 Thiết bị:** nhóm "Chờ duyệt" ở đầu, có mã 6 ký tự, người đăng nhập, ô chọn nhiều máy, nút Duyệt, Từ chối (kèm lý do).
- [x] **AF8 Đặt tên máy mới:** gộp với bước duyệt.
- [x] **AE1 Thiết bị (Quản lý đơn vị):** nút "Duyệt khẩn cấp" kèm lý do.

## 6. So ba vị trí khi xuống xe (thêm 2026-12-22, đã vẽ; mã khung ở docs/07-ui-ux/README.md)

Quy tắc: `docs/04-functions/exit-confirm.md` mục "So ba vị trí".
- [x] **H4 Xác nhận đã xuống:** thêm trạng thái "Đang chờ xe rời trạm", nhắc giữ app mở.
- [x] **J5 Chưa xác nhận được xuống xe:** thêm lý do "Bạn vẫn đang ở gần xe" và "Xe chưa ghé trạm này".

## 7. Hướng dẫn đưa mã QR (thêm 2026-12-22, đã vẽ; mã khung ở docs/07-ui-ux/README.md)

Quy tắc: `docs/04-functions/scan-ticket.md` mục "Hướng dẫn đưa mã vào camera".
- [x] **B1, B2 (POS) và P2 (đầu đọc):** khung ngắm, chỗ cho một câu nhắc; ở P2 chữ to. Khung bám màu trắng.

## 8. eKYC không bắt buộc, hủy vé kỳ, chỉnh trần (thêm 2026-12-22, đã vẽ; mã khung ở docs/07-ui-ux/README.md)

- [x] **G2:** nối thẳng sang H1. G3, G5, G6 mở từ phần ưu đãi trong Tài khoản, thêm nút "Để sau".
- [x] **K3:** vé chưa kích hoạt có nút "Hủy vé, hoàn vào ví" và hộp xác nhận.
- [x] **AB3:** công tắc bật/tắt và ô số lượt cho trần ngày, trần tuần. **AB2:** giá vé kỳ, phạm vi (mọi tuyến hoặc một nhóm giá).

## 9. Quy tắc vận hành (thêm 2026-12-22, đã vẽ; mã khung ở docs/07-ui-ux/README.md)

- [x] **AE2:** nút "Đóng ca cưỡng bức", hộp xác nhận có lý do, cảnh báo máy vừa liên lạc; nhãn "Đóng cưỡng bức" trên ca.
- [x] **F1 (POS):** lựa chọn "Xe gặp sự cố". **E3:** lý do "Chuyển xe do sự cố". **D2:** hộp hỏi lại khi bán nhiều vé. **B1, B2:** cảnh báo xe đã chạy ngược chiều mà chưa kết thúc chuyến.
- [x] **W4 (Quầy):** số chi tại quầy, số giữ lại trong ví, khách đồng ý.

## Đã xong
- [x] **AE6 Đối soát, chờ nộp:** bỏ cột "Phải nộp".
