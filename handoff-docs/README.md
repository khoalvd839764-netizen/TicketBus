# handoff-docs: kế hoạch và gói công việc

Mỗi file là một gói đủ để giao cho một phiên làm (đã gom gọn từ 58 gói xuống **38 gói** để giảm thủ tục chuyển phiên nhưng vẫn tách riêng phần offline làm điểm nhấn đề tài). File này là nơi chuẩn của **trạng thái, thứ tự và phụ thuộc của từng gói**; gói lớn P01–P13 ở [context/PACKAGES.md](../context/PACKAGES.md).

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
| 1. Lõi soát vé | App Hành khách, POS (cả khi mất mạng, bán vé lẻ), Web Admin phần lõi | TS03 |
| 2. Đủ nghiệp vụ | Giá theo số trạm và hoàn chênh, vé kỳ, ưu đãi, trẻ em, duyệt giá, khiếu nại, lịch chạy, điều độ, thông báo, đơn vị vận tải, tối ưu chỉ mục 1 triệu dòng | TS04 |
| 3. Đủ app | App Quầy, đầu đọc cửa ra, App Nhân viên | TS05 |

## Thứ tự làm
Trong mỗi mốc, ưu tiên làm frontend trước. Backend theo hợp đồng API ở `FE01` (mốc 1) và `FE08` (mốc 2–3) nên không phải chờ hết frontend. Các gói cùng một bước không chờ nhau.

**Mốc 1**
1. FE00, TL01, DB01
2. FE01, BE00
3. FE02, FE03, FE06, BE01
4. FE04, FE07, BE02
5. FE05, BE03, TS01
6. BE04
7. BE05 → BE06, TS02
8. TS03
- TL02, TL03: không cần code, xen vào lúc nào cũng được sau TL01; phần Tuần tự & Trạng thái của TL02 nên xong trước BE03, BE04.

**Mốc 2**
1. DB02, DB03, FE08
2. FE09, BE07, BE09
3. FE10, BE08
4. BE10 → TS04

**Mốc 3**
1. FE11, FE12, BE11, BE12
2. TS05 → TL04

**Rủi ro đã kéo lên thử sớm:** ký bằng khóa trong Android Keystore thử ngay trong `FE00` (không đợi tới `FE05`); gọi backend từ điện thoại thật qua Wi-Fi thử ngay trong `BE00`.

## Cần người dùng quyết
| Câu hỏi | Chặn gói | Đề xuất |
|---|---|---|
| Dùng `packages/` chung cho app và web (thay `web/shared`)? | FE00 | Đồng ý (git đã khởi tạo) |
| Khách chưa eKYC có dùng được QR không? | TL01, FE02, FE08, BE01, BE07, DB01 | Theo `dynamic-qr`: phải eKYC |
| Mã thẻ lạ khi POS mất mạng: đặc tả 8.7 và `online-offline` ghi chỉ nhận thẻ đã đăng ký, `scan-ticket` ghi vẫn nhận; POS không tải danh sách thẻ nên không phân biệt được | FE04, BE04 | Theo `scan-ticket`: vẫn nhận, server ghi thất thu (sửa lại đặc tả 8.7 và `online-offline`) |
| Vé kỳ mua rồi có hủy/hoàn được không? Vé ngày/tuần đi mọi tuyến hay theo nhóm giá? | TL01, BE07 | Chốt trong TL01 trước khi code mốc 2 |
| Có cần DFD, tới mức nào? Mẫu đặc tả use case của giảng viên? | TL03 | Hỏi giảng viên |

> **Lưu ý khi code:** các ngưỡng do AI ước lượng (mã duyệt máy 6 ký tự / hạn 24 giờ; tách xe 100 m / chờ 3 phút / gửi vị trí 15 giây / giữ 7 ngày; khung camera 0,8 giây) chưa có số đo thực tế — phải đưa vào biến cấu hình, không gán cứng trong code.

## Frontend
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [FE00](frontend/FE00-khung-token-spike-keystore.md) | Khung dự án, token/component và thử nghiệm Keystore | 1 | P07–P10, P13 |  | chưa làm | |
| [FE01](frontend/FE01-hop-dong-api-moc-1.md) | Hợp đồng API và dữ liệu giả lập (Mốc 1) | 1 | P01, P07, P08, P10 | FE00, TL01 | chưa làm | |
| [FE02](frontend/FE02-app-hanh-khach-loi.md) | App Hành khách, phần lõi | 1 | P07 | FE00, FE01 | chưa làm | |
| [FE03](frontend/FE03-app-soat-ve-giao-dien.md) | App Soát vé, giao diện | 1 | P08 | FE00, FE01 | chưa làm | |
| [FE04](frontend/FE04-app-soat-ve-sqlite-mat-mang.md) | App Soát vé, SQLite và chạy khi mất mạng | 1 | P08 | FE03 | chưa làm | |
| [FE05](frontend/FE05-khoa-thiet-bi-qr-that.md) | Khóa thiết bị, mã QR ký thật và code NFC | 1 | P07, P08 | FE02, FE04, BE01 | chưa làm | |
| [FE06](frontend/FE06-web-admin-khung-tai-khoan-thiet-bi.md) | Web Admin: khung, đăng nhập, tài khoản, thiết bị, phân ca | 1 | P10 | FE00, FE01 | chưa làm | |
| [FE07](frontend/FE07-web-admin-doi-soat-bao-cao-loi.md) | Web Admin: đối soát, chặn, nợ, nghi vấn và báo cáo lõi | 1 | P10 | FE06 | chưa làm | |
| [FE08](frontend/FE08-api-moc-2-app-hanh-khach-mo-rong.md) | Hợp đồng API Mốc 2–3 và App Hành khách mở rộng | 2 | P01, P07, P08 | FE02, FE04 | chưa làm | |
| [FE09](frontend/FE09-web-admin-gia-tuyen-duyet-khieu-nai.md) | Web Admin: giá, tuyến, duyệt và khiếu nại | 2 | P10 | FE07, FE08 | chưa làm | |
| [FE10](frontend/FE10-web-admin-dieu-do-don-vi-van-tai.md) | Web Admin: điều độ, nghỉ, lương, hỗ trợ, đơn vị vận tải và xe | 2 | P10 | FE07, FE09 | chưa làm | |
| [FE11](frontend/FE11-app-quay-dau-doc.md) | App Quầy và Đầu đọc cửa ra | 3 | P08, P09 | FE05, FE08 | chưa làm | |
| [FE12](frontend/FE12-app-nhan-vien.md) | App Nhân viên | 3 | P13 | FE00, FE08 | chưa làm | |

## Backend
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [BE00](backend/BE00-khung-dang-nhap-tai-khoan.md) | Khung backend, gateway, đăng nhập, phiên và tài khoản | 1 | P02, P03 | DB01 | chưa làm | |
| [BE01](backend/BE01-thiet-bi-qr-tuyen-tram.md) | Chứng chỉ thiết bị, QR động và tuyến/trạm | 1 | P03, P06 | BE00 | chưa làm | |
| [BE02](backend/BE02-vi-so-cai-tinh-gia-co-ban.md) | Ví, sổ cái, nạp tiền giả lập và tính giá cơ bản | 1 | P04 | BE01 | chưa làm | |
| [BE03](backend/BE03-ca-chuyen-quet-online.md) | Phân ca, mở ca, chuyến, quét online và bán vé lẻ | 1 | P05 | BE01, BE02 | chưa làm | |
| [BE04](backend/BE04-dong-bo-offline.md) | Đồng bộ lượt offline | 1 | P05 | BE03 | chưa làm | |
| [BE05](backend/BE05-doi-soat-bao-cao-the-chan.md) | Đối soát ca, báo cáo, thẻ, chặn, nợ và lượt nghi vấn | 1 | P04, P05, P10 | BE04 | chưa làm | |
| [BE06](backend/BE06-dong-goi-demo.md) | Đóng gói và chạy demo | 1 | P02, P11 | BE05, FE05, FE07 | chưa làm | |
| [BE07](backend/BE07-gia-day-du-xuong-xe-uu-dai.md) | Giá đầy đủ, vé kỳ, xác nhận xuống, eKYC, ưu đãi và trẻ em | 2 | P03, P04, P05 | BE04, DB02 | chưa làm | |
| [BE08](backend/BE08-duyet-khieu-nai.md) | Duyệt thay đổi, nhật ký và khiếu nại | 2 | P04, P05, P10 | BE07 | chưa làm | |
| [BE09](backend/BE09-lich-chay-dieu-do-ho-tro-do-dong.md) | Lịch chạy, phân ca tuần, điều độ, hỗ trợ và độ đông | 2 | P03, P06, P10 | BE03, DB02 | chưa làm | |
| [BE10](backend/BE10-don-vi-van-tai.md) | Đơn vị vận tải, hợp đồng và xe | 2 | P03, P06, P10 | BE08, BE09 | chưa làm | |
| [BE11](backend/BE11-quay-va-dau-doc-cua-ra.md) | API App Quầy và Đầu đọc cửa ra | 3 | P03, P04, P05, P09 | BE05, BE07, BE08, BE10 | chưa làm | |
| [BE12](backend/BE12-nhan-vien.md) | API App Nhân viên | 3 | P13 | BE09 | chưa làm | |

## Database
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [DB01](database/DB01-postgres-bang-du-lieu-moc-1.md) | PostgreSQL, bảng mốc 1 và dữ liệu mẫu | 1 | P02 |  | chưa làm | |
| [DB02](database/DB02-bang-du-lieu-moc-2-3.md) | Bảng và dữ liệu mẫu mốc 2–3 | 2 | P02 | DB01 | chưa làm | |
| [DB03](database/DB03-chi-muc-do-truy-van.md) | Chỉ mục và đo truy vấn | 2 | P02 | DB01, BE04 | chưa làm | |

## Test
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [TS01](test/TS01-tien-gia-api-phan-quyen.md) | Kiểm thử tiền, giá, hợp đồng API và phân quyền | 1 | P03–P06 | FE01, BE02 | chưa làm | |
| [TS02](test/TS02-offline-va-e2e-moc-1.md) | Mất mạng, đồng bộ và E2E Mốc 1 | 1 | P05, P07, P08, P10 | FE05, FE07, BE04, BE05 | chưa làm | |
| [TS03](test/TS03-nghiem-thu-moc-1-demo.md) | Nghiệm thu Mốc 1 và tập demo | 1 | P11 | TS01, TS02, BE06 | chưa làm | |
| [TS04](test/TS04-nghiem-thu-moc-2.md) | Luồng nghiệp vụ và nghiệm thu Mốc 2 | 2 | P04–P07, P10 | TS03, DB03, FE08, FE09, FE10, BE07–BE10 | chưa làm | |
| [TS05](test/TS05-luong-lien-app-moc-3.md) | Luồng liên app và nghiệm thu Mốc 3 | 3 | P07–P11, P13 | TS04, FE11, FE12, BE11, BE12 | chưa làm | |

## Tài liệu
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [TL01](tai-lieu/TL01-dac-ta-con-thieu.md) | Ba đặc tả chức năng còn thiếu | 1 | P01 |  | chưa làm | |
| [TL02](tai-lieu/TL02-so-do-uml-thiet-ke.md) | Sơ đồ UML thiết kế (Tuần tự, Trạng thái, Lớp, Thành phần, Triển khai, Hoạt động) | 1 | P01 | TL01 | chưa làm | |
| [TL03](tai-lieu/TL03-bfd-dfd-use-case.md) | BFD, DFD, đặc tả Use Case còn lại và đối chiếu từ điển dữ liệu | 1 | P01 | TL01 | chưa làm | |
| [TL04](tai-lieu/TL04-bao-cao-tai-lieu-nop.md) | Bảng ca kiểm thử, báo cáo và tài liệu nộp | 3 | P11 | TL02, TL03, TS05 | chưa làm | |
