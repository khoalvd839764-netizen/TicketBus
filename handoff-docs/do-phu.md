# Độ phủ: yêu cầu nào do gói nào làm

Nội dung từng yêu cầu: [danh-sach-yeu-cau](../docs/02-requirements/danh-sach-yeu-cau.md). Thêm hoặc đổi yêu cầu thì sửa ở đó trước, rồi thêm dòng ở đây. Trạng thái và phụ thuộc của gói: [README](README.md).

## Chức năng
| Mã | Giao diện | Backend | Kiểm ở |
|---|---|---|---|
| FR01 | FE08 | BE01, BE09 | TS04 |
| FR02 | FE02, FE08 | BE00, BE13 | TS02, TS04 |
| FR03 | FE02 | BE02 | TS01, TS02 |
| FR04 | FE08 | BE07 | TS04 |
| FR05 | FE02, FE05 | BE01 | TS02 |
| FR06 | FE08 | BE07 | TS04 |
| FR07 | FE02, FE08 | BE03, BE07 | TS02, TS04 |
| FR08 | FE08 | BE05 | TS04 |
| FR09 | FE08 | BE13 | TS04 |
| FR10 | FE08 | BE13 | TS04 |
| FR11 | FE08 | BE08 | TS04 |
| FR12 | FE08 | BE00, BE09 | TS04 |
| FR13 | FE03 | BE03 | TS02 |
| FR14 | FE03, FE05 | BE03 | TS02 |
| FR15 | FE04 | BE04 | TS02 |
| FR16 | FE03 | BE03 | TS02 |
| FR17 | FE03 | BE03, BE13 | TS02, TS04 |
| FR18 | FE11 | BE11 | TS05 |
| FR19 | FE11 | BE11 | TS01, TS05 |
| FR20 | FE11 | BE11 | TS05 |
| FR21 | FE11 | BE11 | TS05 |
| FR22 | FE11 | BE11 | TS05 |
| FR23 | FE11 | BE11 | TS05 |
| FR24 | FE12 | BE12 | TS05 |
| FR25 | FE12 | BE12 | TS05 |
| FR26 | FE12, FE10 | BE09 | TS05 |
| FR27 | FE10 | BE10 | TS04 |
| FR28 | FE06, FE10 | BE03, BE09 | TS04 |
| FR29 | FE10 | BE09 | TS04 |
| FR30 | FE07 | BE05 | TS02 |
| FR31 | FE10 | BE09 | TS04 |
| FR32 | FE06 | BE00, BE01 | TS01, TS02 |
| FR33 | FE06 | BE00 | TS02 |
| FR34 | FE06 | BE00, BE01 | TS01, TS02 |
| FR35 | FE10 | BE09 | TS05 |
| FR36 | FE10 | BE10 | TS04 |
| FR37 | FE09 | BE08 | TS04 |
| FR38 | FE09 | BE09 | TS04 |
| FR39 | FE09 | BE13 | TS04 |
| FR40 | FE09 | BE08 | TS04 |
| FR41 | FE07 | BE05 | TS02 |
| FR42 | FE09, FE10 | BE08, BE10 | TS04 |
| FR43 | FE06 | BE00 | TS02 |
| FR44 | FE09 | BE08 | TS04 |
| FR45 | FE02, FE03, FE06, FE12 | BE00 | TS01, TS02 |
| FR46 | FE07, FE10 | BE05, BE09 | TS02, TS04 |
| FR47 | — | BE02, BE04, BE07 | TS01, TS04 |
| FR48 | — | BE04, BE05, BE07, BE13 | TS02, TS04 |
| FR49 | FE11 | BE11 | TS05 |
| FR50 | FE14 | DB04, BE15 | TS06 |
| FR51 | FE13 | BE14 | TS06 |
| FR52–FR58 | Làm ngoài các gói FE, BE; xem docs chức năng tương ứng | | test tự động |

## Phi chức năng
| Mã | Gói làm | Kiểm ở |
|---|---|---|
| NFR01 | FE03, FE05, BE03, DB03 | TS03, TS04 |
| NFR02 | FE04, DB03 | TS02, TS04 |
| NFR03 | FE04 | TS02 |
| NFR04 | FE04 | TS02 |
| NFR05 | BE03, BE04 | TS02 |
| NFR06 | BE02 | TS01 |
| NFR07 | FE04 | TS02 |
| NFR08 | FE05 | TS02 |
| NFR09 | BE00 và mọi gói BE | TS01 |
| NFR10 | BE00 | TS01 |
| NFR11 | BE00, BE03, BE11, BE13 | TS01 |
| NFR12 | DB01, DB02 | TS01 |
| NFR13 | — | Không kiểm, chỉ là quy định lưu trữ |
| NFR14 | FE00, FE03 | TS02 |
| NFR15 | FE00, FE06 | FE00, FE06, TS02 (số đo vào TL04) |
| NFR16 | BE00 | Test tự động của BE00 |
| NFR17 | FE00, BE06 | TS02 |
| NFR18 | BE06 | TS03 |
| NFR19 | FE13, BE14 | TS06 |
| NFR20 | BE15, FE14 | TS06 |

## Khung Figma
267 khung ngày 2026-12-22, mỗi khung thuộc một gói frontend; ảnh và số đo: [figma](../docs/07-ui-ux/figma/README.md).

| App | Số khung | Gói |
|---|---|---|
| Soát vé (POS) | 35 | FE03 |
| Hành khách | 40 | FE02 (15), FE08 (25) |
| Đầu đọc cửa ra | 11 | FE11 |
| Quầy | 23 | FE11 |
| Nhân viên | 42 | FE12 |
| Web Admin | 116 | FE06 (32), FE07 (25), FE09 (22), FE10 (37) |
