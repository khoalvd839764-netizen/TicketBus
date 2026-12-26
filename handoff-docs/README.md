# handoff-docs: kế hoạch và gói công việc

Mỗi file là một gói đủ để giao cho một phiên làm (đã gom gọn từ 58 gói xuống 39 gói, thêm 6 gói mốc 4 ngày 2026-12-24 để giảm thủ tục chuyển phiên nhưng vẫn tách riêng phần offline làm điểm nhấn đề tài). File này là nơi chuẩn của **trạng thái, thứ tự và phụ thuộc của từng gói**; gói lớn P01–P13 ở [context/PACKAGES.md](../context/PACKAGES.md).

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
| 4. Tìm đường, báo xuống xe | Tìm địa điểm, gợi ý tuyến kèm giá; khách bấm xuống thì POS kêu | TS06 |

## Thứ tự làm
Các gói được gom thành đợt theo chức năng, làm lần lượt: [timeline công việc](../context/handoffs/2026-12-22-timeline-cong-viec.md). Giao việc cho AI khác cũng theo đợt, lời giao có sẵn ở đó.

Mốc 4 làm theo thứ tự: BE14 → FE13 → DB04 → BE15 → FE14 → TS06.

Backend và frontend cùng theo hợp đồng API ở `FE01` (mốc 1), `FE08` (mốc 2–3) và [moc-4](../docs/06-api/moc-4.md) (mốc 4).

**Rủi ro đã kéo lên thử sớm:** ký bằng khóa trong Android Keystore thử ngay trong `FE00` (không đợi tới `FE05`); gọi backend từ điện thoại thật qua Wi-Fi thử ngay trong `BE00`.

## Cần người dùng quyết
| Câu hỏi | Chặn gói | Đề xuất |
|---|---|---|
| Có cần DFD, tới mức nào? Mẫu đặc tả use case của giảng viên? | TL03 | Hỏi giảng viên |

> **Lưu ý khi code:** các ngưỡng ước lượng (mã duyệt máy 6 ký tự / hạn 24 giờ; tách xe 100 m / chờ 3 phút / gửi vị trí 15 giây / giữ 35 ngày; khung camera 0,8 giây; hạn mức hoàn tiền mặt tại quầy 200.000đ) chưa có số đo thực tế — phải đưa vào biến cấu hình, không gán cứng trong code.

## Frontend
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [FE00](frontend/FE00-khung-token-spike-keystore.md) | Khung dự án, token/component và thử nghiệm Keystore | 1 | P07–P10, P13 |  | chờ review | chờ máy thật (Keystore phần cứng) |
| [FE01](frontend/FE01-hop-dong-api-moc-1.md) | Hợp đồng API và dữ liệu giả lập (Mốc 1) | 1 | P01, P07, P08, P10 | FE00, TL01 | xong | |
| [FE02](frontend/FE02-app-hanh-khach-loi.md) | App Hành khách, phần lõi | 1 | P07 | FE00, FE01 | xong | |
| [FE03](frontend/FE03-app-soat-ve-giao-dien.md) | App Soát vé, giao diện | 1 | P08 | FE00, FE01 | xong | |
| [FE04](frontend/FE04-app-soat-ve-sqlite-mat-mang.md) | App Soát vé, SQLite và chạy khi mất mạng | 1 | P08 | FE03 | xong | |
| [FE05](frontend/FE05-khoa-thiet-bi-qr-that.md) | Khóa thiết bị, mã QR ký thật và code NFC | 1 | P07, P08 | FE02, FE04, BE01 | chờ kiểm máy thật | |
| [FE06](frontend/FE06-web-admin-khung-tai-khoan-thiet-bi.md) | Web Admin: khung, đăng nhập, tài khoản, thiết bị, phân ca | 1 | P10 | FE00, FE01 | xong | |
| [FE07](frontend/FE07-web-admin-doi-soat-bao-cao-loi.md) | Web Admin: đối soát, chặn, nợ, nghi vấn và báo cáo lõi | 1 | P10 | FE06 | xong | |
| [FE08](frontend/FE08-api-moc-2-app-hanh-khach-mo-rong.md) | Hợp đồng API Mốc 2–3 và App Hành khách mở rộng | 2 | P01, P07, P08 | FE02, FE04 | chờ kiểm máy thật | Đợt 6: đủ luồng; còn so Figma bằng ảnh chụp, bản đồ M1/M4, N2, N3 |
| [FE09](frontend/FE09-web-admin-gia-tuyen-duyet-khieu-nai.md) | Web Admin: giá, tuyến, duyệt và khiếu nại | 2 | P10 | FE07, FE08 | chờ review | Đã đóng nợ: chụp 1440×900 so Figma, chạy gateway E2E |
| [FE10](frontend/FE10-web-admin-dieu-do-don-vi-van-tai.md) | Web Admin: điều độ, nghỉ, lương, hỗ trợ, đơn vị vận tải và xe | 2 | P10 | FE07, FE09 | chờ review | Đợt 8: đủ trang điều độ, đơn nghỉ, lương, xe, hỗ trợ, đơn vị, báo cáo |
| [FE11](frontend/FE11-app-quay-dau-doc.md) | App Quầy và Đầu đọc cửa ra | 3 | P08, P09 | FE05, FE08 | chờ kiểm máy thật | Đã chạy trên máy ảo với server thật; còn NFC, quét QR thật, in phiếu, so đủ khung Figma |
| [FE12](frontend/FE12-app-nhan-vien.md) | App Nhân viên | 3 | P13 | FE00, FE08 | chờ review | Đã chạy trên máy ảo với server thật; còn so đủ khung Figma, TA4/TA8 lệch docs |
| [FE13](frontend/FE13-bao-xuong-xe.md) | Bấm xuống từ trên xe và POS kêu báo | 4 | P07, P08 | FE08, BE14 | chờ kiểm máy thật | Đã chạy máy tính bảng thật + máy ảo; còn GPS ngoài đường |
| [FE14](frontend/FE14-tim-duong.md) | Màn tìm địa điểm và gợi ý tuyến | 4 | P07 | BE15 | chờ review | Đã chạy máy ảo; còn chữ 130%, mất mạng |

## Backend
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [BE00](backend/BE00-khung-dang-nhap-tai-khoan.md) | Khung backend, gateway, đăng nhập, phiên và tài khoản | 1 | P02, P03 | DB01 | xong | |
| [BE01](backend/BE01-thiet-bi-qr-tuyen-tram.md) | Chứng chỉ thiết bị, QR động và tuyến/trạm | 1 | P03, P06 | BE00 | xong | |
| [BE02](backend/BE02-vi-so-cai-tinh-gia-co-ban.md) | Ví, sổ cái, nạp tiền giả lập và tính giá cơ bản | 1 | P04 | BE01 | xong | |
| [BE03](backend/BE03-ca-chuyen-quet-online.md) | Phân ca, mở ca, chuyến, quét online và bán vé lẻ | 1 | P05 | BE01, BE02 | xong | |
| [BE04](backend/BE04-dong-bo-offline.md) | Đồng bộ lượt offline | 1 | P05 | BE03 | xong | |
| [BE05](backend/BE05-doi-soat-bao-cao-the-chan.md) | Đối soát ca, báo cáo, thẻ, chặn, nợ và lượt nghi vấn | 1 | P04, P05, P10 | BE04 | xong | |
| [BE06](backend/BE06-dong-goi-demo.md) | Đóng gói và chạy demo | 1 | P02, P11 | BE05, FE05, FE07 | xong | |
| [BE07](backend/BE07-gia-day-du-xuong-xe.md) | Giá đầy đủ, vé kỳ và xác nhận xuống | 2 | P04, P05 | BE04, DB02 | xong | |
| [BE08](backend/BE08-duyet-khieu-nai.md) | Duyệt thay đổi, nhật ký và khiếu nại | 2 | P04, P05, P10 | BE07 | xong | Đợt 7: migration `0011`, API, 5/5 test `test_dot7_be08.py` pass |
| [BE09](backend/BE09-lich-chay-dieu-do-ho-tro-do-dong.md) | Lịch chạy, phân ca tuần, điều độ, hỗ trợ và độ đông | 2 | P03, P06, P10 | BE03, DB02 | chờ review | Đợt 8: migration `0014`, API, test |
| [BE10](backend/BE10-don-vi-van-tai.md) | Đơn vị vận tải, hợp đồng và xe | 2 | P03, P06, P10 | BE08, BE09 | chờ review | Đợt 8: migration `0015`, `ChangeRequests COMPANY`, exclusion constraint |
| [BE13](backend/BE13-ekyc-uu-dai-tre-em.md) | eKYC giả lập, ưu đãi và trẻ em | 2 | P03, P04, P05 | BE07 | xong | |
| [BE11](backend/BE11-quay-va-dau-doc-cua-ra.md) | API App Quầy và Đầu đọc cửa ra | 3 | P03, P04, P05, P09 | BE05, BE08, BE10, BE13 | chờ review | Đã sửa sau 2 vòng review, xem `2026-12-23-review-part-1.md` |
| [BE12](backend/BE12-nhan-vien.md) | API App Nhân viên | 3 | P13 | BE09 | chờ review | Đợt 10: `/api/v1/staff/*`, tính công theo giờ bắt đầu chuyến |
| [BE14](backend/BE14-bao-xuong-xe-pos.md) | Báo xuống xe lên POS | 4 | P05 | BE07 | xong | Migration `0019` |
| [BE15](backend/BE15-tim-dia-diem-goi-y-tuyen.md) | Tìm địa điểm và gợi ý tuyến | 4 | P04, P06 | DB04 | xong | p95 tìm địa điểm 236 ms, đo trên 377.192 dòng |

## Database
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [DB01](database/DB01-postgres-bang-du-lieu-moc-1.md) | PostgreSQL, bảng mốc 1 và dữ liệu mẫu | 1 | P02 |  | xong | |
| [DB02](database/DB02-bang-du-lieu-moc-2-3.md) | Bảng và dữ liệu mẫu mốc 2–3 | 2 | P02 | DB01 | chờ review | Đợt 6–8: xong `0008`–`0015` và seed idempotent |
| [DB03](database/DB03-chi-muc-do-truy-van.md) | Chỉ mục và đo truy vấn | 2 | P02 | DB01, BE04 | chờ review | Đã đo `EXPLAIN ANALYZE` + HTTP gateway 1M lượt (p50=3.10ms, p95=4.97ms) |
| [DB04](database/DB04-dia-diem-duong-tuyen.md) | Địa điểm và đường tuyến | 4 | P02, P06 | DB02 | xong | Migration `0021`; nạp bằng `tb.sh load-places` |

## Test
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [TS01](test/TS01-tien-gia-api-phan-quyen.md) | Kiểm thử tiền, giá, hợp đồng API và phân quyền | 1 | P03–P06 | FE01, BE02 | xong | |
| [TS02](test/TS02-offline-va-e2e-moc-1.md) | Mất mạng, đồng bộ và E2E Mốc 1 | 1 | P05, P07, P08, P10 | FE05, FE07, BE04, BE05 | chờ kiểm máy thật | còn Playwright, Maestro |
| [TS03](test/TS03-nghiem-thu-moc-1-demo.md) | Nghiệm thu Mốc 1 và tập demo | 1 | P11 | TS01, TS02, BE06 | chờ kiểm máy thật | |
| [TS04](test/TS04-nghiem-thu-moc-2.md) | Luồng nghiệp vụ và nghiệm thu Mốc 2 | 2 | P04–P07, P10 | TS03, DB03, FE08, FE09, FE10, BE07–BE10, BE13 | chờ review | Đợt 8: `test_ts04_moc2.py` + 335/335 backend, 181/181 frontend |
| [TS05](test/TS05-luong-lien-app-moc-3.md) | Luồng liên app và nghiệm thu Mốc 3 | 3 | P07–P11, P13 | TS04, FE11, FE12, BE11, BE12 | chờ kiểm máy thật | Đã chạy luồng liên app trên máy ảo; còn NFC, QR, GPS thật và bấm trên Web Admin |
| [TS06](test/TS06-nghiem-thu-moc-4.md) | Nghiệm thu Mốc 4 | 4 | P04–P08 | FE13, FE14 | chờ kiểm máy thật | Luồng chính đạt; phần còn lại ở handoff |

## Tài liệu
| Gói | Việc | Mốc | Thuộc | Cần trước | Trạng thái | Đang giữ |
|---|---|---|---|---|---|---|
| [TL01](tai-lieu/TL01-dac-ta-con-thieu.md) | Ba đặc tả chức năng còn thiếu | 1 | P01 |  | xong | |
| [TL02](tai-lieu/TL02-so-do-uml-thiet-ke.md) | Sơ đồ UML thiết kế (Tuần tự, Trạng thái, Lớp, Thành phần, Triển khai, Hoạt động) | 1 | P01 | TL01 | chưa làm | |
| [TL03](tai-lieu/TL03-bfd-dfd-use-case.md) | BFD, DFD, đặc tả Use Case còn lại và đối chiếu từ điển dữ liệu | 1 | P01 | TL01 | chưa làm | |
| [TL04](tai-lieu/TL04-bao-cao-tai-lieu-nop.md) | Bảng ca kiểm thử, báo cáo và tài liệu nộp | 3 | P11 | TL02, TL03, TS05 | chưa làm | |
