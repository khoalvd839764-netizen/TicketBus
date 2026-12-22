# Độ phủ: yêu cầu nào do gói nào làm

Nội dung từng yêu cầu: [danh-sach-yeu-cau](../docs/02-requirements/danh-sach-yeu-cau.md). Thêm hoặc đổi yêu cầu thì sửa ở đó trước, rồi thêm dòng ở đây. Trạng thái và phụ thuộc của gói: [README](README.md).

## Chức năng
| Mã | Giao diện | Backend | Kiểm ở |
|---|---|---|---|
| FR01 | FE08 | BE05, BE15 | TS08 |
| FR02 | FE03, FE08 | BE01, BE12 | TS05, TS08 |
| FR03 | FE03 | BE03 | TS01, TS05 |
| FR04 | FE08 | BE11 | TS08 |
| FR05 | FE03, FE12 | BE02 | TS03, TS05 |
| FR06 | FE08 | BE11 | TS08 |
| FR07 | FE03, FE08 | BE07, BE11 | TS05, TS08 |
| FR08 | FE08 | BE10 | TS08 |
| FR09 | FE08 | BE12 | TS08 |
| FR10 | FE08 | BE12 | TS08 |
| FR11 | FE08 | BE13 | TS08 |
| FR12 | FE08 | BE15 | TS08 |
| FR13 | FE04 | BE06 | TS05 |
| FR14 | FE04, FE12 | BE07 | TS05 |
| FR15 | FE05 | BE08 | TS03 |
| FR16 | FE04 | BE07 | TS05 |
| FR17 | FE04 | BE07, BE12 | TS05, TS08 |
| FR18 | FE10 | BE16 | TS07 |
| FR19 | FE10 | BE16 | TS02, TS07 |
| FR20 | FE10 | BE16 | TS07 |
| FR21 | FE10 | BE16 | TS07 |
| FR22 | FE10 | BE16 | TS07 |
| FR23 | FE10 | BE16 | TS07 |
| FR24 | FE11 | BE18 | TS07 |
| FR25 | FE11 | BE18 | TS07 |
| FR26 | FE11, FE14 | BE15 | TS07 |
| FR27 | FE16 | BE17 | TS08 |
| FR28 | FE07, FE14 | BE06, BE14 | TS08 |
| FR29 | FE14 | BE14 | TS08 |
| FR30 | FE15 | BE09 | TS04 |
| FR31 | FE14 | BE14 | TS08 |
| FR32 | FE07 | BE01, BE02 | TS04 |
| FR33 | FE07 | BE01 | TS04 |
| FR34 | FE07 | BE01, BE02 | TS04 |
| FR35 | FE14 | BE15 | TS07 |
| FR36 | FE16 | BE17 | TS08 |
| FR37 | FE09 | BE13 | TS08 |
| FR38 | FE09 | BE14 | TS08 |
| FR39 | FE09 | BE12 | TS08 |
| FR40 | FE09 | BE13 | TS08 |
| FR41 | FE15 | BE10 | TS04 |
| FR42 | FE09, FE16 | BE13, BE17 | TS08 |
| FR43 | FE07 | BE01 | TS04 |
| FR44 | FE09 | BE13 | TS08 |
| FR45 | FE03, FE04, FE06, FE11 | BE01 | TS02, TS04 |
| FR46 | FE14, FE15 | BE09, BE14 | TS04, TS08 |
| FR47 | — | BE03, BE04, BE08, BE11 | TS01, TS08 |
| FR48 | — | BE08, BE10, BE12 | TS03, TS08 |
| FR49 | FE13 | BE19 | TS07 |

## Phi chức năng
| Mã | Gói làm | Kiểm ở |
|---|---|---|
| NFR01 | FE04, FE12, BE07 | TS06 |
| NFR02 | FE05 | TS03 |
| NFR03 | FE05 | TS03 |
| NFR04 | DB04, FE05 | TS03 |
| NFR05 | BE07, BE08 | TS03 |
| NFR06 | BE03 | TS01 |
| NFR07 | DB04, FE05 | TS03 |
| NFR08 | FE12 | TS03 |
| NFR09 | BE01 và mọi gói BE | TS02 |
| NFR10 | BE01 | TS02 |
| NFR11 | BE01, BE07, BE12, BE16 | TS02 |
| NFR12 | DB02 | TS02 |
| NFR13 | — | Không kiểm, chỉ là quy định lưu trữ |
| NFR14 | FE01, FE04 | TS05 |
| NFR15 | FE01 | FE01, số đo vào TL06 |
| NFR16 | BE00 | Test tự động của BE00 |
| NFR17 | BE20 | TS04, TS05 |
| NFR18 | BE20 | TS06 |

## Khung Figma
246 khung ngày 2026-12-22, mỗi khung thuộc một gói frontend; mã khung ghi trong file gói.

| App | Số khung | Gói |
|---|---|---|
| Soát vé (POS) | 28 | FE04 |
| Hành khách | 35 | FE03 (15), FE08 (20) |
| Đầu đọc cửa ra | 10 | FE13 |
| Quầy | 20 | FE10 |
| Nhân viên | 42 | FE11 |
| Web Admin | 111 | FE06, FE07, FE09, FE14, FE15, FE16 |
