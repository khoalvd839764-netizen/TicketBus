# Gói công việc chính

Trạng thái: `chưa làm`, `đang làm`, `chờ review`, `xong`, `bị chặn`.
Trước khi bắt đầu một gói, ghi `đang làm` để AI khác không làm trùng.
Dự án một người: cột "Đang giữ" ghi công cụ AI / phiên đang làm (vd `Claude Code`, `Codex`).

Mỗi gói P chia thành gói nhỏ (FE, BE, DB, TS, TL) kèm trạng thái riêng ở [handoff-docs](../handoff-docs/README.md).

| ID | Gói công việc | Trạng thái | Đang giữ | Handoff mới nhất | Ghi chú |
|---|---|---|---|---|---|
| P01 | Đặc tả & UML (Use Case, ERD, Sequence, kiến trúc) | đang làm | | `2026-12-22-fe01.md` | 2026-12-22: 6 vai trò (thêm IT đơn vị), Quản lý theo đơn vị vận tải (đặc tả mục 3, 8.17–8.22), toàn hệ thống, 6 module, đơn vị vận tải (đặc tả 8.9, 8.23–8.26); Đặc tả, RBAC, online/offline đã chốt; 2026-12-21: POS cầm tay + đầu đọc cửa ra, giá bậc số trạm (đặc tả 8.13–8.15); đã viết 15 chức năng (`docs/04-functions/`) và ERD (`docs/diagrams/erd/`), theo mô hình "Ghi nhận khi offline"; đã có Use Case (`docs/diagrams/usecase/`); đã viết hợp đồng API mốc 1 (`docs/06-api/moc-1.md`, FE01 xong); bước tiếp: sơ đồ tuần tự, trạng thái, lớp, BFD, DFD (gói TL01–TL03), endpoint mốc 2–3 (FE08) |
| P02 | Hạ tầng: Docker Compose, nginx, PostgreSQL, migration/seed | đang làm | | `2026-12-23-dot-7.md` | Đợt 6: `0008`–`0010`; Đợt 7: `0011_be08_change_complaints`, `0013_change_notices`, `0012_db03_indexes` (đo 1M lượt bằng `EXPLAIN ANALYZE`, từ điển dữ liệu 53 bảng, 493 cột) |
| P03 | Backend `identity` (đơn vị vận tải, tài khoản, phiên, thiết bị, thông báo, hỗ trợ) | đang làm | | `2026-12-23-dot-7.md` | Đợt 6: eKYC giả lập, hồ sơ HSSV, mã QR trẻ em (`today_count`, `last_scan_at`), thông báo, `reveal-phone`; còn hỗ trợ (BE09) |
| P04 | Backend `fare_wallet` (ví, sổ cái, tính giá, vé kỳ, thẻ, nợ, chặn) | đang làm | | `2026-12-23-dot-7.md` | Đợt 6: BE07 xong; Đợt 7: `recalculate_week_scans_in_tx` bù trừ hoàn khiếu nại qua `v_ride_fares.complaint_refunded`, `list_passenger_cards` trả tên/số dư thẻ quản lý hộ; nghiệm thu: nạp hộ vào ví chủ thẻ (`card_id`) |
| P05 | Backend `pos_ops` (ca, chuyến, quét, đồng bộ idempotent, nghi vấn, đối soát, khiếu nại) | đang làm | | `2026-12-23-dot-7.md` | Đợt 5–6 xong; Đợt 7: BE08 xong (khiếu nại nhiều lượt, hoàn ngưỡng `REFUND_APPROVAL_LIMIT`, chống hoàn hai lần) |
| P06 | Backend `route_crowding` + ETL OSM | đang làm | | `2026-12-22-dot-2.md` | Đã có ETL, demo bản đồ và API công khai tuyến/trạm (`BE01` chờ máy thật); thêm độ đông ở `BE09`, hợp đồng giao tuyến: `company-onboarding.md` |
| P07 | App Hành khách (`mobile/passenger`) | đang làm | | `2026-12-23-dot-7.md` | Đợt 6–7: màn nạp hộ, thêm tên/số dư/nạp tiền N2, `Hôm nay x/4` & lần gần nhất N3; chờ cài native module (Leaflet M1/M4, lưu ảnh in N3), chụp Figma và kiểm máy thật |
| P08 | App Soát vé – POS offline (`mobile/pos`) | đang làm | | `2026-12-23-dot-6.md` | Đợt 4–6 xong; Đợt 7: POS offline báo Đỏ `CHILD_QR_DISABLED` khi tắt `CHILD_QR_ENABLED` trong policy; chờ kiểm máy thật |
| P09 | App Quầy (`mobile/counter`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Mốc 3; thay Web Quầy + NFC Bridge (đặc tả 8.6); 2026-12-21 thêm đổi thẻ lỗi, gợi ý nạp, tra cứu theo chuyến, phiếu hướng dẫn; 2026-12-22 thêm nhận bàn giao tiền ca; thẻ chỉ phát khi khách yêu cầu; tra cứu khách có lý do: `docs/03-rbac/` |
| P10 | Web Admin (`web/admin`) và backend `scheduling`, `reporting` | đang làm | | `2026-12-23-dot-7.md` | Đợt 5 (FE07) xong; Đợt 7: BE08 xong, FE09 Web Admin (duyệt, nhật ký, tuyến, giá/chính sách/trần/vé kỳ, lịch chạy mock, HSSV, khiếu nại) code & build xong; đã nghiệm thu và sửa lỗi duyệt thay đổi, thêm tên tuyến theo ngày và thông báo; còn chụp so 22 khung Figma, FE10, BE09, BE10 |
| P11 | Kịch bản demo & báo cáo | đang làm | | `2026-12-23-dot-5.md` | TS02, TS03 chờ kiểm trên hai điện thoại thật; luồng demo tắt/bật mạng đã chạy trên cụm riêng và máy ảo |
| P12 | Thiết kế UI & prototype Figma (28 màn) | đang làm | Claude Code | `2026-12-20-figma-prototype.md` | Giao diện "Kính trước" đã áp cho 246 khung (Web Admin phân biệt theo vai trò), người dùng đã duyệt, đã nối prototype; còn bấm thử, đo tương phản; logo, icon, màu đã xuất về `docs/07-ui-ux/` |
| P13 | App Nhân viên (`mobile/staff`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Mốc 3: `docs/04-functions/staff-app.md`, báo lỗi: `support-ticket.md` |
