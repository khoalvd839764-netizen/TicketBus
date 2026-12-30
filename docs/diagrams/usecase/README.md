# Sơ đồ Use Case

- 7 sơ đồ: 1 tổng quát, 6 theo tác nhân; 68 use case. Đặc tả 15 use case chính: [dac-ta-use-case.md](dac-ta-use-case.md).
- Mỗi sơ đồ có 3 bản: `.svg` để xem, `.png` để chèn Word, `.puml` để mở bằng PlantUML. Cả ba sinh từ [build_usecase.py](../../src/build_usecase.py), sửa ở đó rồi chạy lại.
- Ký hiệu: «include» là bước luôn phải làm; «extend» là phần chỉ xảy ra khi có điều kiện; mũi tên tam giác rỗng là tác nhân con kế thừa tác nhân cha.
- Nhân viên là tác nhân cha của Nhân viên xe và Thu ngân, chỉ dùng trong sơ đồ, không phải vai trò. Quản lý đơn vị và Quản lý Trung tâm là một vai trò ([03-rbac](../../03-rbac/README.md)). Quản lý Trung tâm là tác nhân cha trừu tượng (báo cáo), hai tác nhân con là Trung tâm Khai thác và Trung tâm Vé, khách hàng; không có tài khoản mang vai trò cha.

### 0. Use Case tổng quát

![Use Case tổng quát](uc0-tong-quat.svg)

### 1. Khách vãng lai và Khách hàng (App Hành khách)

![Khách vãng lai và Khách hàng (App Hành khách)](uc1-khach-hang.svg)

### 2. Nhân viên xe (App Soát vé)

![Nhân viên xe (App Soát vé)](uc2-nhan-vien-xe.svg)

### 3. Thu ngân (App Quầy)

![Thu ngân (App Quầy)](uc3-thu-ngan.svg)

### 4. Nhân viên xe và Thu ngân (App Nhân viên)

![Nhân viên xe và Thu ngân (App Nhân viên)](uc4-app-nhan-vien.svg)

### 5. Quản lý đơn vị và IT đơn vị (Web Admin)

![Quản lý đơn vị và IT đơn vị (Web Admin)](uc5-don-vi.svg)

### 6. Quản lý Trung tâm và Admin (Web Admin)

![Quản lý Trung tâm và Admin (Web Admin)](uc6-trung-tam.svg)

## Danh sách use case

Cột "Yêu cầu" trỏ tới mã ở [danh-sach-yeu-cau](../../02-requirements/danh-sach-yeu-cau.md).

| Mã | Use case | Tác nhân hoặc quan hệ | Yêu cầu |
|---|---|---|---|
| UC01 | Tra cứu tuyến, trạm, giá vé | Khách vãng lai | FR-MAP-01 |
| UC02 | [Đăng ký tài khoản](dac-ta-use-case.md#uc02-đăng-ký-tài-khoản) | Khách vãng lai | FR-AUTH-01 |
| UC03 | Đăng nhập | Khách hàng, mọi vai trò nhân viên, quản lý | FR-AUTH-01, FR-AUTH-07 |
| UC04 | [Nạp tiền vào ví](dac-ta-use-case.md#uc04-nạp-tiền-vào-ví) | Khách hàng, Cổng thanh toán | FR-PAY-01 |
| UC05 | Mua vé ngày, tuần, tháng | Khách hàng | FR-PAY-02 |
| UC06 | Hiện mã QR lên xe | Khách hàng | FR-AUTH-02 |
| UC07 | [Xác nhận xuống xe](dac-ta-use-case.md#uc07-xác-nhận-xuống-xe) | Khách hàng | FR-PAY-03, FR-PAY-10 |
| UC08 | Xem lịch sử chuyến và ví | Khách hàng | FR-PAY-01, FR-PAY-04 |
| UC09 | Quản lý thẻ NFC | Khách hàng | FR-PAY-05 |
| UC10 | Quản lý mã QR của con | Khách hàng | FR-DISC-01 |
| UC11 | Nộp hồ sơ ưu đãi | Khách hàng | FR-DISC-02 |
| UC12 | [Gửi khiếu nại](dac-ta-use-case.md#uc12-gửi-khiếu-nại) | Khách hàng, Thu ngân | FR-MGT-01, FR-DISC-03 |
| UC13 | Xem thông báo | Khách hàng | FR-MGT-02 |
| UC14 | [Mở ca soát vé](dac-ta-use-case.md#uc14-mở-ca-soát-vé) | Nhân viên xe | FR-SCAN-01 |
| UC15 | Bắt đầu, kết thúc chuyến | Nhân viên xe | FR-SCAN-01 |
| UC16 | [Soát vé](dac-ta-use-case.md#uc16-soát-vé) | Nhân viên xe | FR-SCAN-02 |
| UC17 | [Soát vé khi mất mạng](dac-ta-use-case.md#uc17-soát-vé-khi-mất-mạng) | extend UC16 | FR-SCAN-03 |
| UC18 | Đồng bộ lượt đã ghi | include vào UC19 | FR-SCAN-03, FR-SCAN-09 |
| UC19 | [Kết ca soát vé](dac-ta-use-case.md#uc19-kết-ca-soát-vé) | Nhân viên xe | FR-SCAN-01 |
| UC20 | [Bán vé lẻ](dac-ta-use-case.md#uc20-bán-vé-lẻ) | Nhân viên xe | FR-SCAN-04 |
| UC21 | Thêm trẻ em đi cùng | extend UC16 | FR-SCAN-05 |
| UC22 | Mở, kết ca quầy | Thu ngân | FR-SCAN-06 |
| UC23 | Tra cứu khách | include vào UC26; include vào UC25; include vào UC27; include vào UC12 | FR-PAY-06 |
| UC24 | [Làm thẻ mới](dac-ta-use-case.md#uc24-làm-thẻ-mới) | Thu ngân | FR-PAY-07 |
| UC25 | Đổi, trả, khóa thẻ | Thu ngân | FR-PAY-07 |
| UC26 | Nạp tiền mặt | Thu ngân | FR-PAY-08 |
| UC27 | Nhận hồ sơ ưu đãi | Thu ngân | FR-DISC-03 |
| UC28 | [Nhận bàn giao tiền ca](dac-ta-use-case.md#uc28-nhận-bàn-giao-tiền-ca) | Thu ngân | FR-SCAN-07 |
| UC29 | Xem lịch làm, lương tạm tính | Nhân viên | FR-OPS-01 |
| UC30 | Xin nghỉ | Nhân viên | FR-OPS-02 |
| UC31 | Gửi yêu cầu hỗ trợ | Nhân viên, Quản lý đơn vị | FR-OPS-03 |
| UC32 | Quản lý xe | Quản lý đơn vị | FR-OPS-04 |
| UC33 | [Phân ca](dac-ta-use-case.md#uc33-phân-ca) | Quản lý đơn vị | FR-OPS-05 |
| UC34 | Điều độ trong ngày | Quản lý đơn vị | FR-OPS-06 |
| UC35 | Duyệt đơn nghỉ | Quản lý đơn vị | FR-OPS-06 |
| UC36 | Đối soát ca, xử lý lệch tiền | Quản lý đơn vị | FR-SCAN-08 |
| UC37 | Đặt đơn giá lương | Quản lý đơn vị | FR-OPS-07 |
| UC38 | Khóa, thu hồi khẩn cấp | Quản lý đơn vị | FR-AUTH-03 |
| UC39 | Quản lý nhân viên | IT đơn vị | FR-AUTH-04 |
| UC40 | Quản lý thiết bị, phiên | IT đơn vị | FR-AUTH-05 |
| UC41 | Xử lý yêu cầu hỗ trợ | IT đơn vị | FR-OPS-08 |
| UC42 | [Quản lý đơn vị vận tải](dac-ta-use-case.md#uc42-quản-lý-đơn-vị-vận-tải) | Trung tâm Khai thác | FR-OPS-09 |
| UC43 | Soạn thay đổi tuyến, giá, chính sách | Trung tâm Khai thác | FR-MGT-03 |
| UC44 | Đặt lịch chạy | Trung tâm Khai thác | FR-OPS-10 |
| UC45 | Duyệt hồ sơ ưu đãi | Trung tâm Vé, khách hàng | FR-DISC-04 |
| UC46 | [Xử lý khiếu nại](dac-ta-use-case.md#uc46-xử-lý-khiếu-nại) | Trung tâm Vé, khách hàng | FR-MGT-04 |
| UC47 | Xử lý thẻ chặn, nợ, lượt nghi vấn | Trung tâm Vé, khách hàng | FR-MGT-05 |
| UC48 | [Duyệt thay đổi](dac-ta-use-case.md#uc48-duyệt-thay-đổi) | Admin | FR-MGT-06 |
| UC49 | Quản lý tài khoản quản lý | Admin | FR-AUTH-06 |
| UC50 | Xem nhật ký thay đổi | Admin | FR-MGT-07 |
| UC51 | Xem, xuất báo cáo | Quản lý đơn vị, Quản lý Trung tâm, Admin | FR-MGT-08 |
| UC52 | Tính giá và trừ ví | include vào UC16 | FR-PAY-09 |
| UC53 | Xác thực OTP | include vào UC02; include vào UC03; include vào UC24 | FR-AUTH-01 |
| UC54 | Xác thực danh tính | extend UC02; Dịch vụ định danh | FR-AUTH-01 |
| UC55 | Trả nợ | extend UC04 | FR-PAY-01 |
| UC56 | Báo mất thẻ | extend UC09 | FR-PAY-05 |
| UC57 | Xếp người thay | extend UC34; extend UC35 | FR-OPS-06 |
| UC58 | Ghi lượt miễn vé | Nhân viên xe | FR-SCAN-05 |
| UC59 | Tìm địa điểm, gợi ý tuyến | Khách vãng lai | FR-MAP-02 |
| UC60 | Báo xe tới đón | Khách hàng | FR-MAP-03 |
| UC61 | Gửi phản ánh dịch vụ | Khách hàng | FR-MGT-10 |
| UC62 | Báo khẩn cấp (SOS) | Nhân viên xe | FR-MGT-09 |
| UC63 | Xử lý báo động SOS | Quản lý đơn vị, Quản lý Trung tâm | FR-MGT-09 |
| UC64 | Trả lời phản ánh dịch vụ | Quản lý đơn vị | FR-MGT-11 |
| UC65 | Ghi nhận nộp tiền ngân hàng | Quản lý đơn vị | FR-SCAN-11 |
| UC66 | Xác minh việc từ khiếu nại | Trung tâm Khai thác | FR-MGT-12 |
| UC67 | Duyệt, thu hồi xác thực CCCD | Trung tâm Vé, khách hàng | FR-DISC-04 |
| UC68 | Nhận báo khách xuống, khách chờ | Nhân viên xe | FR-SCAN-10 |
