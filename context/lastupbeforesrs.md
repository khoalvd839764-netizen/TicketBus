# Cập nhật cuối trước khi viết SRS
Gom mọi thay đổi người dùng muốn làm nốt trước khi viết SRS. Mục nào xong thì đổi trạng thái; xong hết mới chốt docs để viết SRS. Trạng thái: `chờ chốt` (cần người dùng quyết), `chưa làm`, `xong`.

| # | Nội dung | Trạng thái |
|---|---|---|
| 1 | Web Admin chỉ hỏi OTP khi cần, nhớ trình duyệt 30 ngày | xong 2026-12-28, đã review và thử trên máy dev |
| 2 | Dữ liệu mẫu 30 ngày để test và lấy số liệu báo cáo (`tb.sh load-demo`) | xong 2026-12-28, đã nạp vào máy dev |
| 3 | Đổi hai đơn vị vận tải mẫu theo thực tế: SaigonBus và Phương Trang (FUTA) | xong 2026-12-28 (dùng tên thật) |
| 4 | Bỏ yêu cầu Admin thứ hai xác nhận, một Admin là đủ | xong 2026-12-28, đã review |
| 5 | Rà soát web: chỗ khó dùng, chỗ lệch quy tắc | xong 2026-12-28, đã review |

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
- ~~Chỉ cho bản dev và demo trên máy, không nạp lên AWS.~~ Đổi 2026-12-29 (người dùng chốt): được nạp lên AWS khi bấm nạp dữ liệu mẫu, **sau đó đổi tên hai doanh nghiệp thành tên giả định** (`db/seed/fake_company_names.py`).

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

## 5. Rà soát web (2026-12-28)
Chụp 53 trang của 5 vai trò trên bản sao dữ liệu dev. Người dùng chốt: mọi mức giá, phần trăm giảm để quản lý tự đặt (đã có sẵn ở "Giá và chính sách"), không tách nhóm học sinh và sinh viên; sửa các mục còn lại.

### A. Lệch quy tắc nghiệp vụ
1. **Duyệt hồ sơ HSSV không hiện tên khách**, chỉ hiện mã `268380e1`; API cũng không trả tên. Người duyệt không đối chiếu được với tên trên thẻ học sinh.
2. **Giờ làm:** mặc định nghỉ giữa hai ca 10 giờ, trong khi Bộ luật Lao động (Điều 110) yêu cầu ít nhất 12 giờ khi chuyển ca. Chưa cảnh báo quá 48 giờ một tuần và lái liên tục quá 4 giờ. Luật 118/2025 sửa Điều 64 từ 1/7/2026: bỏ mức 10 giờ lái một ngày, giữ mức 4 giờ liên tục ([LSVN](https://lsvn.vn/sua-doi-quy-dinh-gioi-han-thoi-gian-lai-xe-o-to-toi-da-trong-ngay-a167579.html)); cần đối chiếu văn bản gốc trước khi trích vào luận.
3. **Đặc tả ghi miễn vé "dự kiến kéo dài hết 2027"**, báo ghi đến hết 2026 ([VnExpress](https://vnexpress.net/tp-hcm-mien-ve-xe-buyt-tu-hom-nay-5091793.html)). Giai đoạn 2027 đến 2030 mới là dự thảo: miễn cho học sinh, người cao tuổi; sinh viên giảm 50% vé tháng ([CafeF](https://cafef.vn/ai-duoc-mien-giam-gia-ve-xe-buyt-va-metro-tai-tphcm-giai-doan-2027-2030-188261213204159433.chn)). Hệ thống đang gộp học sinh và sinh viên một nhóm giảm 50%.
4. **Dữ liệu mẫu sai quy tắc:** có đề nghị đổi giá do Vé và khách hàng soạn (chỉ Khai thác được soạn); vài người có hai ca cách nhau 0 đến 8 giờ.

### B. Khó dùng
1. Danh sách quá dài, không tìm được: Lịch chạy (khoảng 290 dòng, 21.800 px), Tuyến (182 dòng), Duyệt CCCD, Nộp ngân hàng (105 ca, tích từng dòng).
2. Tổng quan và Báo cáo của đơn vị liệt kê cả trăm tuyến không có số liệu.
3. Lộ mã kỹ thuật: `pass_price:WEEK:ALL`, `route:7281b5dd-...`, `STOP_MISMATCH`, mã tham chiếu dài ở Nhật ký, mã `a8f1c0e0` thay tên trẻ ở danh sách chặn.
4. Thẻ SOS che góc phải mọi trang của Trung tâm kể cả khi đã có người nhận; che cả nút thao tác.
5. Thời gian nhận SOS ghi "25313 phút".
6. Tra cứu khách báo "Không có bản ghi nào phù hợp" khi chưa tìm; tab báo cáo của Admin bị cắt; tuyến trùng số (hai tuyến 03) không phân biệt được trong danh sách.

## 6. Đồng bộ docs trước khi viết (2026-12-29)
Docs khớp code tới thời điểm này; cách đối chiếu và kết quả test ở [handoff](handoffs/2026-12-29-dong-bo-docs.md). Còn thiếu cho báo cáo (trạng thái chuẩn ở [danh-sach-yeu-cau mục 3](../docs/02-requirements/danh-sach-yeu-cau.md)):
- Chưa vẽ: sơ đồ tuần tự, lớp, trạng thái, phân rã chức năng, luồng dữ liệu.
- Mới có một phần: sơ đồ hoạt động, thành phần, triển khai theo ký hiệu UML; đặc tả từng use case (15 trên 68); bảng ca kiểm thử để nộp.
- PDF màn hình, PDF tổng quan và khung Figma còn giao diện, quy tắc cũ (hai Admin, OTP mỗi lần, màu riêng từng web).
