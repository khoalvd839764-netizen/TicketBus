# handoff-docs: kế hoạch và gói công việc

Mỗi file là một gói đủ để giao cho một phiên làm. File này là nơi chuẩn của **trạng thái, thứ tự và phụ thuộc của từng gói**; gói lớn P01–P13 ở [context/PACKAGES.md](../context/PACKAGES.md).

- Quy tắc chung theo mảng: [frontend/](frontend/README.md) · [backend/](backend/README.md) · [database/](database/README.md) · [test/](test/README.md) · [tai-lieu/](tai-lieu/README.md)
- Yêu cầu nào do gói nào làm và kiểm: [do-phu.md](do-phu.md)

## Cách nhận một gói
1. Đọc `README.md` của mảng, file của gói, và các docs gói đó dẫn tới.
2. Ghi `đang làm` vào bảng dưới; kiểm cột "Cần trước" đã xong.
3. Làm xong: đổi trạng thái, viết handoff theo [context/handoffs](../context/handoffs/README.md). Kế hoạch ở đây, kết quả ở handoff.

Trạng thái: `chưa làm`, `đang làm`, `chờ review`, `xong`, `bị chặn`. Đổi "Cần trước" thì sửa cả dòng đầu file gói.

## Ba mốc
Phạm vi là toàn hệ thống ([đặc tả 8.9](../docs/00-dac-ta-tong-quan.md)). Gói nghiệm thu của mốc qua hết rồi mới sang mốc sau, để lúc nào cũng có bản demo được.

| Mốc | Có gì để demo | Nghiệm thu |
|---|---|---|
| 1. Lõi soát vé | App Hành khách, POS (cả khi mất mạng, bán vé lẻ), Web Admin phần lõi | TS06 |
| 2. Đủ nghiệp vụ | Giá theo số trạm và hoàn chênh, vé kỳ, ưu đãi, trẻ em, duyệt giá, khiếu nại, lịch chạy, điều độ, thông báo, đơn vị vận tải | TS08 |
| 3. Đủ app | App Quầy, đầu đọc cửa ra, App Nhân viên | TS07 |

## Thứ tự làm
Trong mỗi mốc, người dùng chọn làm frontend trước. Backend theo hợp đồng API ở FE02 nên không phải chờ hết frontend. Các gói cùng một bước không chờ nhau.

**Mốc 1**
1. FE00, TL01, DB01
2. FE01, FE02, DB02, BE00
3. FE03, FE04, FE06, DB04, DB03, BE01
4. FE05, FE07, BE02, BE03, BE05, TS02
5. FE12, FE15, BE04, BE06
6. BE07, TS01, TS04, TS05
7. BE08 → BE09, BE10, DB05, TS03
8. BE20 → TS06
- TL02 → TL03, và TL04, TL05: không cần code, xen vào lúc nào cũng được; TL02 nên xong trước BE07.

**Mốc 2**
1. FE08, FE09, FE14, DB06
2. FE16, BE15
3. BE11, BE14
4. BE12, BE13
5. BE17 → TS08

**Mốc 3**
1. FE10, FE11, FE13
2. BE16, BE18, BE19
3. TS07 → TL06

**Rủi ro nên thử sớm:** ký bằng khóa trong Android Keystore (FE12) và gọi backend từ điện thoại thật qua Wi-Fi (BE00). Hỏng một trong hai thì phải đổi cách làm, nên thử ngay khi có khung app.

## Cần người dùng quyết
| Câu hỏi | Chặn gói | Đề xuất |
|---|---|---|
| Dùng `packages/` chung cho app và web, và khởi tạo git? | FE00 | Đồng ý cả hai |
| Khách chưa eKYC có dùng được QR không? | TL01, FE08, BE12 | Theo `dynamic-qr`: phải eKYC |
| Mã thẻ lạ khi POS mất mạng: đặc tả 8.7 và `online-offline` ghi chỉ nhận thẻ đã đăng ký, `scan-ticket` ghi vẫn nhận; POS không tải danh sách thẻ nên không phân biệt được | FE05, BE08 | Theo `scan-ticket`: vẫn nhận, server ghi thất thu |
| Đổi giá, đổi cách tính của tuyến lưu phiên bản cũ ở đâu? `FareGroups` có ngày hiệu lực nhưng `Routes` trỏ thẳng vào một dòng; `Routes` không có ngày hiệu lực. Lượt offline về sau ngày đổi sẽ tính sai giá | DB02, BE04 | Tách `FareGroupPrices` và `RouteVersions`, mỗi bảng có ngày hiệu lực |
| Giá vé ngày, tuần, tháng lưu ở đâu? Chưa có bảng | DB06, BE11 | Thêm `PassPrices` theo loại vé, nhóm giá, ngày hiệu lực |
| Có cần DFD, tới mức nào? Mẫu đặc tả use case của giảng viên? | TL04, TL05 | Hỏi giảng viên |

## Frontend
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [FE00](frontend/FE00-khung-du-an.md) | Dựng khung dự án | 1 | P07–P10, P13 |  | chưa làm | |
| [FE01](frontend/FE01-mau-chu-component.md) | Bảng màu, chữ và component app | 1 | P07, P08 | FE00 | chưa làm | |
| [FE02](frontend/FE02-hop-dong-api-gia-lap.md) | Hợp đồng API và dữ liệu giả lập | 1 | P01, P07–P10, P13 | FE00, TL01 | chưa làm | |
| [FE03](frontend/FE03-app-hanh-khach.md) | App Hành khách, phần lõi | 1 | P07 | FE01, FE02 | chưa làm | |
| [FE04](frontend/FE04-app-soat-ve-giao-dien.md) | App Soát vé, giao diện | 1 | P08 | FE01, FE02 | chưa làm | |
| [FE05](frontend/FE05-app-soat-ve-mat-mang.md) | App Soát vé, chạy khi mất mạng | 1 | P08 | FE04, DB04 | chưa làm | |
| [FE06](frontend/FE06-web-admin-dang-nhap-menu.md) | Web Admin: khung, đăng nhập, menu | 1 | P10 | FE00, FE02 | chưa làm | |
| [FE07](frontend/FE07-web-admin-cac-man.md) | Web Admin: tài khoản, thiết bị, phân ca | 1 | P10 | FE06 | chưa làm | |
| [FE12](frontend/FE12-khoa-thiet-bi-qr-that.md) | Khóa thiết bị và mã QR ký thật | 1 | P07, P08 | FE03, FE05, BE02 | chưa làm | |
| [FE15](frontend/FE15-web-admin-doi-soat-bao-cao.md) | Web Admin: đối soát, chặn, nợ, báo cáo | 1 | P10 | FE07 | chưa làm | |
| [FE08](frontend/FE08-app-hanh-khach-mo-rong.md) | App Hành khách, phần mở rộng | 2 | P07, P08 | FE03 | chưa làm | |
| [FE09](frontend/FE09-web-admin-mo-rong.md) | Web Admin: giá, tuyến, duyệt, khiếu nại | 2 | P10 | FE15 | chưa làm | |
| [FE14](frontend/FE14-web-admin-dieu-do-ho-tro.md) | Web Admin: điều độ, nghỉ, lương, hỗ trợ | 2 | P10 | FE15 | chưa làm | |
| [FE16](frontend/FE16-web-admin-don-vi-van-tai.md) | Web Admin: đơn vị vận tải và xe | 2 | P10 | FE09, FE14 | chưa làm | |
| [FE10](frontend/FE10-app-quay.md) | App Quầy | 3 | P09 | FE01, FE02 | chưa làm | |
| [FE11](frontend/FE11-app-nhan-vien.md) | App Nhân viên | 3 | P13 | FE01, FE02 | chưa làm | |
| [FE13](frontend/FE13-dau-doc-cua-ra.md) | Đầu đọc cửa ra | 3 | P08 | FE05, FE12 | chưa làm | |

## Backend
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [BE00](backend/BE00-khung-backend.md) | Khung backend và gateway | 1 | P02, P03 | DB01 | chưa làm | |
| [BE01](backend/BE01-dang-nhap-tai-khoan.md) | Đăng nhập, phiên, tài khoản | 1 | P03 | BE00, DB02 | chưa làm | |
| [BE02](backend/BE02-thiet-bi-qr.md) | Chứng chỉ thiết bị và QR động | 1 | P03 | BE01 | chưa làm | |
| [BE03](backend/BE03-vi-so-cai.md) | Ví, sổ cái, nạp tiền giả lập | 1 | P04 | BE01 | chưa làm | |
| [BE04](backend/BE04-tinh-gia.md) | Tính giá và trừ tiền | 1 | P04 | BE03, BE05 | chưa làm | |
| [BE05](backend/BE05-tuyen-tram.md) | Tuyến và trạm | 1 | P06 | DB03 | chưa làm | |
| [BE06](backend/BE06-ca-chuyen.md) | Phân ca, mở ca, chuyến | 1 | P05 | BE01, BE05 | chưa làm | |
| [BE07](backend/BE07-quet-online.md) | Quét vé khi có mạng, bán vé lẻ | 1 | P05 | BE02, BE04, BE06 | chưa làm | |
| [BE08](backend/BE08-dong-bo-offline.md) | Đồng bộ lượt offline | 1 | P05 | BE07 | chưa làm | |
| [BE09](backend/BE09-doi-soat-bao-cao.md) | Đối soát ca và báo cáo | 1 | P05, P10 | BE08 | chưa làm | |
| [BE10](backend/BE10-the-chan-nghi-van.md) | Thẻ, chặn, nợ và lượt nghi vấn | 1 | P04, P05 | BE08 | chưa làm | |
| [BE20](backend/BE20-dong-goi-demo.md) | Đóng gói và chạy demo | 1 | P02, P11 | BE09, BE10, FE12, FE15 | chưa làm | |
| [BE11](backend/BE11-gia-day-du-xuong-xe.md) | Giá đầy đủ, vé kỳ, xác nhận xuống | 2 | P04, P05 | BE08, BE15, DB06 | chưa làm | |
| [BE12](backend/BE12-uu-dai-tre-em.md) | eKYC giả lập, ưu đãi, trẻ em | 2 | P03, P04 | BE11 | chưa làm | |
| [BE13](backend/BE13-duyet-khieu-nai.md) | Duyệt thay đổi, nhật ký, khiếu nại | 2 | P04, P05, P10 | BE11 | chưa làm | |
| [BE14](backend/BE14-lich-chay-dieu-do.md) | Lịch chạy, phân ca tuần, điều độ | 2 | P10 | BE06, BE15, DB06 | chưa làm | |
| [BE15](backend/BE15-thong-bao-ho-tro-do-dong.md) | Thông báo, hỗ trợ kỹ thuật, độ đông | 2 | P03, P06 | BE08, DB06 | chưa làm | |
| [BE17](backend/BE17-don-vi-van-tai.md) | Đơn vị vận tải, hợp đồng, xe | 2 | P03, P06, P10 | BE13, BE14 | chưa làm | |
| [BE16](backend/BE16-quay.md) | API App Quầy | 3 | P04, P05, P09 | BE09, BE10, BE12, BE13 | chưa làm | |
| [BE18](backend/BE18-nhan-vien.md) | API App Nhân viên | 3 | P13 | BE14, BE15 | chưa làm | |
| [BE19](backend/BE19-dau-doc-cua-ra.md) | API đầu đọc cửa ra | 3 | P03, P05 | BE11, BE17 | chưa làm | |

## Database
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [DB01](database/DB01-postgres-alembic.md) | PostgreSQL và Alembic | 1 | P02 |  | chưa làm | |
| [DB02](database/DB02-bang-cot-loi.md) | Bảng mốc 1 | 1 | P02 | DB01 | chưa làm | |
| [DB03](database/DB03-du-lieu-mau.md) | Dữ liệu mẫu | 1 | P02 | DB02 | chưa làm | |
| [DB04](database/DB04-sqlite-pos.md) | SQLite trên POS | 1 | P08 | FE02 | chưa làm | |
| [DB05](database/DB05-chi-muc.md) | Chỉ mục và đo truy vấn | 1 | P02 | DB03, BE08 | chưa làm | |
| [DB06](database/DB06-bang-mo-rong.md) | Bảng mốc 2 và 3 | 2 | P02 | DB02 | chưa làm | |

## Test
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [TS01](test/TS01-tien-va-gia.md) | Tiền và tính giá | 1 | P04 | BE04 | chưa làm | |
| [TS02](test/TS02-api-phan-quyen.md) | Hợp đồng API và phân quyền | 1 | P03–P06 | FE02, BE01 | chưa làm | |
| [TS03](test/TS03-dong-bo-offline.md) | Mất mạng và đồng bộ | 1 | P05, P08 | FE05, FE12, BE08 | chưa làm | |
| [TS04](test/TS04-e2e-web.md) | Luồng Web Admin | 1 | P10 | FE15 | chưa làm | |
| [TS05](test/TS05-e2e-app.md) | Luồng App Hành khách và POS | 1 | P07, P08 | FE05, FE12 | chưa làm | |
| [TS06](test/TS06-nghiem-thu-demo.md) | Nghiệm thu mốc 1 và tập demo | 1 | P11 | TS01–TS05, DB05, BE20 | chưa làm | |
| [TS08](test/TS08-nghiem-thu-moc-2.md) | Luồng nghiệp vụ và nghiệm thu mốc 2 | 2 | P04–P07, P10 | TS06, FE08, FE09, FE14, FE16, BE11–BE15, BE17 | chưa làm | |
| [TS07](test/TS07-luong-lien-app.md) | Luồng qua nhiều app, nghiệm thu mốc 3 | 3 | P07–P11, P13 | TS08, FE10, FE11, FE13, BE16, BE18, BE19 | chưa làm | |

## Tài liệu
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [TL01](tai-lieu/TL01-dac-ta-con-thieu.md) | Ba đặc tả chức năng còn thiếu | 1 | P01 |  | chưa làm | |
| [TL02](tai-lieu/TL02-tuan-tu-trang-thai.md) | Sơ đồ tuần tự và trạng thái | 1 | P01 | TL01 | chưa làm | |
| [TL03](tai-lieu/TL03-lop-thanh-phan-hoat-dong.md) | Sơ đồ lớp, thành phần, triển khai, hoạt động | 1 | P01 | TL02 | chưa làm | |
| [TL04](tai-lieu/TL04-bfd-dfd.md) | Phân rã chức năng và luồng dữ liệu | 1 | P01 |  | chưa làm | |
| [TL05](tai-lieu/TL05-use-case-tu-dien.md) | Đặc tả use case còn lại | 1 | P01 | TL01 | chưa làm | |
| [TL06](tai-lieu/TL06-bao-cao.md) | Bảng ca kiểm thử, báo cáo, tài liệu nộp | 3 | P11 | TL02–TL05, TS07 | chưa làm | |
