# Cập nhật cuối trước khi viết SRS
Gom mọi thay đổi người dùng muốn làm nốt trước khi viết SRS. Mục nào xong thì đổi trạng thái; xong hết mới chốt docs để viết SRS. Trạng thái: `chờ chốt` (cần người dùng quyết), `chưa làm`, `xong`.

| # | Nội dung | Trạng thái |
|---|---|---|
| 1 | Web Admin chỉ hỏi OTP khi cần, nhớ trình duyệt 30 ngày | xong 2026-12-28, đã review và thử trên máy dev |
| 2 | Dữ liệu mẫu 30 ngày để test và lấy số liệu báo cáo (`tb.sh load-demo`) | xong 2026-12-28, đã nạp vào máy dev |
| 3 | Đổi hai đơn vị vận tải mẫu theo thực tế: SaigonBus và Phương Trang (FUTA) | xong 2026-12-28 (dùng tên thật) |
| 4 | Bỏ yêu cầu Admin thứ hai xác nhận, một Admin là đủ | xong 2026-12-28, đã review |

## 1. Web Admin chỉ hỏi OTP khi cần
- **Vấn đề:** lần đăng nhập nào cũng phải nhập OTP. Web tự đăng xuất sau 30 phút không thao tác nên bị hỏi liên tục.
- **Hiện tại:** docs chốt OTP mỗi lần đăng nhập ([08-security](../docs/08-security/README.md), [auth-ekyc](../docs/04-functions/auth-ekyc.md)). Làm mục này thì phải sửa cả hai.
- **Đã chốt (2026-12-28):** nhập đúng OTP một lần thì trình duyệt được nhớ 30 ngày, lần sau chỉ cần mật khẩu.
- **Vẫn hỏi OTP khi:** trình duyệt mới, xóa cookie, quá 30 ngày; đổi hoặc đặt lại mật khẩu; đổi số điện thoại; tài khoản bị khóa rồi mở lại; đổi vai trò; bị đăng xuất từ xa.
- **An toàn:**
  - Ô "Nhớ trình duyệt này" mặc định không chọn, cho máy dùng chung.
  - Nút "Quên mọi trình duyệt đã nhớ" trong tài khoản.
  - Mã nhận diện nằm trong cookie `HttpOnly`, `SameSite=Strict`; server chỉ lưu bản băm, gắn với đúng một tài khoản.
- **Đánh đổi:** người biết mật khẩu và ngồi đúng máy đã nhớ thì vào được không cần OTP.
- **Phạm vi:** backend, web, bản giả lập, một migration. Không phải build lại 4 app.
- **Kiểm:** từng trường hợp phải hỏi lại OTP ở trên; cookie của tài khoản này không dùng được cho tài khoản khác; cookie hết hạn hoặc bị sửa thì hỏi OTP.

## 2. Dữ liệu mẫu 30 ngày
- Database dev gần như trống (34 lượt quét, chưa có khiếu nại, phản ánh, nộp ngân hàng) nên báo cáo không có số liệu.
- Dữ liệu người là bịa. Số liệu lấy từ bộ này chỉ là **minh họa**, không ghi vào luận như kết quả đo thật.
- Chỉ cho bản dev và demo trên máy, không nạp lên AWS.

## 3. Đơn vị vận tải mẫu theo thực tế
- **Hiện tại:** "Công ty TNHH MTV Xe khách Sài Gòn (SAMCO)" giữ gần hết các tuyến, "Hợp tác xã Vận tải 19/5" giữ tuyến 19, 53.
- **Tra cứu 2026-12-28:** Xe khách Sài Gòn đã cổ phần hóa, thương hiệu SaigonBus; SAMCO là cổ đông 49% ([báo cáo thường niên 2021](https://static2.vietstock.vn/vietstock/2022/3/28/1_bsg_2022_3_28_eb58a33_bsg__bctn2021.pdf)). Phương Trang trúng 35/37 tuyến có trợ giá chạy từ 1/8/2025 ([VOH](https://voh.com.vn/giao-thong/37-tuyen-xe-buyt-xanh-o-tphcm-vua-tim-duoc-nha-thau-601434.html), [Tiền Phong](https://tienphong.vn/tphcm-chinh-thuc-van-hanh-35-tuyen-xe-buyt-co-tro-gia-trong-do-co-27-tuyen-xe-dien-post1765212.html)). Chưa có danh sách tuyến đầy đủ theo từng đơn vị.
- **Đã chốt (2026-12-28):** đổi tên hiển thị thành "CTCP Xe khách Sài Gòn (SaigonBus)" và "CTCP Xe khách Phương Trang (FUTA Bus Lines)" ở seed, bản giả lập, docs, database dev; giữ nguyên tên đăng nhập và mã nội bộ để không hỏng test.
- **Lưu ý:** dữ liệu mẫu có lệch tiền, khiếu nại, trễ chuyến gắn với tên công ty thật, nên luận và bản demo phải ghi rõ là dữ liệu giả định.
- Làm sau mục 2 vì cùng sửa phần seed.

## 4. Một Admin là đủ
- **Người dùng muốn (2026-12-28):** bỏ bước Admin thứ hai xác nhận vì bất tiện; thực tế thường chỉ có một Admin cấp cao.
- **Áp dụng cho:** tạo tài khoản Admin, trao phạm vi Trung tâm, đổi số điện thoại của Quản lý, IT, Admin.
- **Giữ nguyên:** Quản lý Trung tâm soạn, Admin duyệt (giá, chính sách, tuyến, hợp đồng, hoàn tiền vượt mức); hai Quản lý đơn vị kiểm khoản lương riêng.
- **Đã chốt (2026-12-28):** một Admin làm là có hiệu lực ngay, **không** phải nhập lại OTP. Vẫn ghi nhật ký và báo cho người bị ảnh hưởng.
- **Admin mất điện thoại khi chỉ có một Admin:** cần lệnh khôi phục chạy trên máy chủ, vì không còn ai xác nhận đổi số.
- Không giới hạn cứng số Admin ở 1: vẫn tạo được Admin dự phòng.
- Sửa docs: 03-rbac, duoc-lam-khong-duoc-lam, timetable-dispatch, đặc tả mục 3. Làm sau mục 1 vì cùng sửa phần đăng nhập, tài khoản.
