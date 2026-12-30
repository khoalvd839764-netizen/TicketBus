# Độ phủ: yêu cầu nào do gói nào làm

Nội dung từng yêu cầu: [danh-sach-yeu-cau](../docs/02-requirements/danh-sach-yeu-cau.md). Thêm hoặc đổi yêu cầu thì sửa ở đó trước, rồi thêm dòng ở đây. Trạng thái và phụ thuộc của gói: [README](README.md).

## Chức năng
| Mã | Giao diện | Backend | Kiểm ở |
|---|---|---|---|
| FR-AUTH-01 | FE02, FE08 | BE00, BE13 | TS02, TS04 |
| FR-AUTH-02 | FE02, FE05 | BE01 | TS02 |
| FR-AUTH-03 | FE06 | BE00, BE01 | TS01, TS02 |
| FR-AUTH-04 | FE06 | BE00 | TS02 |
| FR-AUTH-05 | FE06 | BE00, BE01 | TS01, TS02 |
| FR-AUTH-06 | FE06 | BE00 | TS02 |
| FR-AUTH-07 | FE02, FE03, FE06, FE12 | BE00 | TS01, TS02 |
| FR-PAY-01 | FE02 | BE02 | TS01, TS02 |
| FR-PAY-02 | FE08 | BE07 | TS04 |
| FR-PAY-03 | FE08 | BE07 | TS04 |
| FR-PAY-04 | FE02, FE08 | BE03, BE07 | TS02, TS04 |
| FR-PAY-05 | FE08 | BE05 | TS04 |
| FR-PAY-06 | FE11 | BE11 | TS01, TS05 |
| FR-PAY-07 | FE11 | BE11 | TS05 |
| FR-PAY-08 | FE11 | BE11 | TS05 |
| FR-PAY-09 | — | BE02, BE04, BE07 | TS01, TS04 |
| FR-PAY-10 | FE11 | BE11 | TS05 |
| FR-SCAN-01 | FE03 | BE03 | TS02 |
| FR-SCAN-02 | FE03, FE05 | BE03 | TS02 |
| FR-SCAN-03 | FE04 | BE04 | TS02 |
| FR-SCAN-04 | FE03 | BE03 | TS02 |
| FR-SCAN-05 | FE03 | BE03, BE13 | TS02, TS04 |
| FR-SCAN-06 | FE11 | BE11 | TS05 |
| FR-SCAN-07 | FE11 | BE11 | TS05 |
| FR-SCAN-08 | FE07 | BE05 | TS02 |
| FR-SCAN-09 | — | BE04, BE05, BE07, BE13 | TS02, TS04 |
| FR-SCAN-10 | FE13 | BE14 | TS06 |
| FR-DISC-01 | FE08 | BE13 | TS04 |
| FR-DISC-02 | FE08 | BE13 | TS04 |
| FR-DISC-03 | FE11 | BE11 | TS05 |
| FR-DISC-04 | FE09 | BE13 | TS04 |
| FR-MAP-01 | FE08 | BE01, BE09 | TS04 |
| FR-MAP-02 | FE14 | DB04, BE15 | TS06 |
| FR-OPS-01 | FE12 | BE12 | TS05 |
| FR-OPS-02 | FE12 | BE12 | TS05 |
| FR-OPS-03 | FE12, FE10 | BE09 | TS05 |
| FR-OPS-04 | FE10 | BE10 | TS04 |
| FR-OPS-05 | FE06, FE10 | BE03, BE09 | TS04 |
| FR-OPS-06 | FE10 | BE09 | TS04 |
| FR-OPS-07 | FE10 | BE09 | TS04 |
| FR-OPS-08 | FE10 | BE09 | TS05 |
| FR-OPS-09 | FE10 | BE10 | TS04 |
| FR-OPS-10 | FE09 | BE09 | TS04 |
| FR-MGT-01 | FE08 | BE08 | TS04 |
| FR-MGT-02 | FE08 | BE00, BE09 | TS04 |
| FR-MGT-03 | FE09 | BE08 | TS04 |
| FR-MGT-04 | FE09 | BE08 | TS04 |
| FR-MGT-05 | FE07 | BE05 | TS02 |
| FR-MGT-06 | FE09, FE10 | BE08, BE10 | TS04 |
| FR-MGT-07 | FE09 | BE08 | TS04 |
| FR-MGT-08 | FE07, FE10 | BE05, BE09 | TS02, TS04 |
| FR-AUTH-08, FR-SCAN-11, FR-MAP-03, FR-MGT-09, FR-MGT-10, FR-MGT-11, FR-MGT-12 | Làm ngoài các gói FE, BE; xem docs chức năng tương ứng | | test tự động |

## Phi chức năng
| Mã | Gói làm | Kiểm ở |
|---|---|---|
| NFR-PERF-01 | FE03, FE05, BE03, DB03 | TS03, TS04 |
| NFR-PERF-02 | FE04, DB03 | TS02, TS04 |
| NFR-PERF-03 | FE13, BE14 | TS06 |
| NFR-AVL-01 | FE04 | TS02 |
| NFR-AVL-02 | FE04 | TS02 |
| NFR-REL-01 | BE03, BE04 | TS02 |
| NFR-REL-02 | BE02 | TS01 |
| NFR-REL-03 | FE04 | TS02 |
| NFR-SEC-01 | FE05 | TS02 |
| NFR-SEC-02 | BE00 và mọi gói BE | TS01 |
| NFR-SEC-03 | BE00 | TS01 |
| NFR-PRV-01 | BE00, BE03, BE11, BE13 | TS01 |
| NFR-PRV-02 | BE15, FE14 | TS06 |
| NFR-AUD-01 | DB01, DB02 | TS01 |
| NFR-AUD-02 | — | Không kiểm, chỉ là quy định lưu trữ |
| NFR-UX-01 | FE00, FE03 | TS02 |
| NFR-UX-02 | FE00, FE06 | FE00, FE06, TS02 (số đo vào TL04) |
| NFR-MNT-01 | BE00 | Test tự động của BE00 |
| NFR-CMP-01 | FE00, BE06 | TS02 |
| NFR-DEP-01 | BE06 | TS03 |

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
