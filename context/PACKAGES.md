# Gói công việc chính

Trạng thái: `chưa làm`, `đang làm`, `chờ review`, `xong`, `bị chặn`.
Trước khi bắt đầu một gói, ghi `đang làm` để AI khác không làm trùng.
Dự án một người: cột "Đang giữ" ghi công cụ AI / phiên đang làm (vd `Claude Code`, `Codex`).

Mỗi gói P chia thành gói nhỏ (FE, BE, DB, TS, TL) kèm trạng thái riêng ở [handoff-docs](../handoff-docs/README.md).

| ID | Gói công việc | Trạng thái | Đang giữ | Handoff mới nhất | Ghi chú |
|---|---|---|---|---|---|
| P01 | Đặc tả & UML (Use Case, ERD, Sequence, kiến trúc) | đang làm | | `2026-12-22-fe01.md` | 2026-12-22: 6 vai trò (thêm IT đơn vị), Quản lý theo đơn vị vận tải (đặc tả mục 3, 8.17–8.22), toàn hệ thống, 6 module, đơn vị vận tải (đặc tả 8.9, 8.23–8.26); Đặc tả, RBAC, online/offline đã chốt; 2026-12-21: POS cầm tay + đầu đọc cửa ra, giá bậc số trạm (đặc tả 8.13–8.15); đã viết 15 chức năng (`docs/04-functions/`) và ERD (`docs/diagrams/erd/`), theo mô hình "Ghi nhận khi offline"; đã có Use Case (`docs/diagrams/usecase/`); đã viết hợp đồng API mốc 1 (`docs/06-api/moc-1.md`, FE01 xong); bước tiếp: sơ đồ tuần tự, trạng thái, lớp, BFD, DFD (gói TL01–TL03), endpoint mốc 2–3 (FE08) |
| P02 | Hạ tầng: Docker Compose, nginx, PostgreSQL, migration/seed | đang làm | | `2026-12-23-dot-8.md` | Đợt 8: `0014_be09_ops_tables`, `0015_be10_companies_vehicles`, `seed_m2_be09_be10.py`; DB03 đã đo HTTP p50=3.10ms, p95=4.97ms trên 1M lượt |
| P03 | Backend `identity` (đơn vị vận tải, tài khoản, phiên, thiết bị, thông báo, hỗ trợ) | đang làm | | `2026-12-23-dot-8.md` | Đợt 8: hoàn thiện hỗ trợ (`support_tickets`), đơn vị vận tải qua `ChangeRequests COMPANY`, hợp đồng/tuyến và xe (`BE09`, `BE10`) |
| P04 | Backend `fare_wallet` (ví, sổ cái, tính giá, vé kỳ, thẻ, nợ, chặn) | đang làm | | `2026-12-23-dot-7.md` | Đợt 6: BE07 xong; Đợt 7: `recalculate_week_scans_in_tx` bù trừ hoàn khiếu nại qua `v_ride_fares.complaint_refunded`, `list_passenger_cards` trả tên/số dư thẻ quản lý hộ; nghiệm thu: nạp hộ vào ví chủ thẻ (`card_id`) |
| P05 | Backend `pos_ops` (ca, chuyến, quét, đồng bộ idempotent, nghi vấn, đối soát, khiếu nại) | đang làm | | `2026-12-24-moc-4-docs.md` | Đợt 5–6 xong; Đợt 7: BE08 xong (khiếu nại nhiều lượt, hoàn ngưỡng `REFUND_APPROVAL_LIMIT`, chống hoàn hai lần); mốc 4: BE14 (báo xuống xe lên POS) chờ review |
| P06 | Backend `route_crowding` + ETL OSM | đang làm | | `2026-12-22-dot-2.md` | Đã có ETL, demo bản đồ và API công khai tuyến/trạm (`BE01` chờ máy thật); thêm độ đông ở `BE09`, hợp đồng giao tuyến: `company-onboarding.md`; mốc 4: DB04, BE15 (tìm địa điểm, gợi ý tuyến) chưa làm |
| P07 | App Hành khách (`mobile/passenger`) | đang làm | | `2026-12-23-dot-7.md` | Đợt 6–7: màn nạp hộ, thêm tên/số dư/nạp tiền N2, `Hôm nay x/4` & lần gần nhất N3; chờ cài native module (Leaflet M1/M4, lưu ảnh in N3), chụp Figma và kiểm máy thật; mốc 4: FE13, FE14 chưa làm |
| P08 | App Soát vé – POS offline (`mobile/pos`) | chờ review | | `2026-12-23-ui-part-2.md` | Đã dựng chế độ Đầu đọc cửa ra (P1–P6, Q1–Q5), HMAC khớp vector Python, hàng đợi SQLite giữ `REJECTED`; đã chạy máy ảo; chờ NFC, QR, GPS thật; mốc 4: FE13 (POS kêu báo) chưa làm |
| P09 | App Quầy (`mobile/counter`) | chờ review | | `2026-12-23-ui-part-2.md` | Đã thay màn mẫu bằng giao diện thật nối API, thêm `return-preview` & `RETURN_PREVIEW_CHANGED`, `MoneyOpRunner`, Keystore; đã chạy máy ảo; chờ NFC thật, in phiếu, so Figma |
| P10 | Web Admin (`web/admin`) và backend `scheduling`, `reporting` | chờ review | | `2026-12-23-dot-8.md` | Đợt 8: xong BE09, BE10, FE10 (điều độ, đơn nghỉ, lương, xe, hỗ trợ, đơn vị vận tải, báo cáo đúng lịch & mất mạng) và TS04 |
| P11 | Kịch bản demo & báo cáo | đang làm | | `2026-12-23-dot-5.md` | TS02, TS03 chờ kiểm trên hai điện thoại thật; luồng demo tắt/bật mạng đã chạy trên cụm riêng và máy ảo |
| P12 | Thiết kế UI & prototype Figma (28 màn) | đang làm | Claude Code | `2026-12-20-figma-prototype.md` | Giao diện "Kính trước" đã áp cho 246 khung (Web Admin phân biệt theo vai trò), người dùng đã duyệt, đã nối prototype; còn bấm thử, đo tương phản; logo, icon, màu đã xuất về `docs/07-ui-ux/` |
| P13 | App Nhân viên (`mobile/staff`) | chờ review | | `2026-12-23-ui-part-2.md` | Đã thay màn mẫu bằng giao diện thật nối API (R/S/T/TA), đổi theo vai trò ca từ API, lưu lịch offline, miễn trừ lương tạm tính; đã chạy máy ảo; chờ so Figma |
