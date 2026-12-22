# Gói công việc chính

Trạng thái: `chưa làm`, `đang làm`, `chờ review`, `xong`, `bị chặn`.
Trước khi bắt đầu một gói, ghi `đang làm` để AI khác không làm trùng.
Dự án một người: cột "Đang giữ" ghi công cụ AI / phiên đang làm (vd `Claude Code`, `Codex`).

Mỗi gói P chia thành gói nhỏ (FE, BE, DB, TS, TL) kèm trạng thái riêng ở [handoff-docs](../handoff-docs/README.md).

| ID | Gói công việc | Trạng thái | Đang giữ | Handoff mới nhất | Ghi chú |
|---|---|---|---|---|---|
| P01 | Đặc tả & UML (Use Case, ERD, Sequence, kiến trúc) | đang làm | | `2026-12-22-ke-hoach-code.md` | 2026-12-22: 6 vai trò (thêm IT đơn vị), Quản lý theo đơn vị vận tải (đặc tả mục 3, 8.17–8.22), toàn hệ thống, 6 module, đơn vị vận tải (đặc tả 8.9, 8.23–8.26); Đặc tả, RBAC, online/offline đã chốt; 2026-12-21: POS cầm tay + đầu đọc cửa ra, giá bậc số trạm (đặc tả 8.13–8.15); đã viết 15 chức năng (`docs/04-functions/`) và ERD (`docs/diagrams/erd/`), theo mô hình "Ghi nhận khi offline"; đã có Use Case (`docs/diagrams/usecase/`); bước tiếp: sơ đồ tuần tự, trạng thái, lớp, BFD, DFD (gói TL01–TL03), endpoint API (FE01, FE08) |
| P02 | Hạ tầng: Docker Compose, nginx, PostgreSQL, migration/seed | chưa làm | | `2026-12-22-ke-hoach-code.md` | Đã có khung thư mục rỗng |
| P03 | Backend `identity` (đơn vị vận tải, tài khoản, phiên, thiết bị, thông báo, hỗ trợ) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Đăng ký và duyệt máy: `device-enrollment.md`; 6 vai trò: `docs/03-rbac/` |
| P04 | Backend `fare_wallet` (ví, sổ cái, tính giá, vé kỳ, thẻ, nợ, chặn) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Giá theo bậc số trạm, ghép lượt lên/xuống: `docs/04-functions/fare-calculation.md`; xác nhận xuống: `exit-confirm.md` |
| P05 | Backend `pos_ops` (ca, chuyến, quét, đồng bộ idempotent, nghi vấn, đối soát, khiếu nại) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Điểm nhấn đề tài; thiết kế ở `docs/00-architecture/online-offline.md`; bàn giao tiền ca: `shift-reconciliation.md` |
| P06 | Backend `route_crowding` + ETL OSM | đang làm | | `2026-12-22-ke-hoach-code.md` | Đã có ETL và demo bản đồ; thêm hợp đồng giao tuyến: `company-onboarding.md` |
| P07 | App Hành khách (`mobile/passenger`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Đã chốt số dư tối thiểu, Chuyến đang đi, lịch sử ghép lượt (đặc tả mục 4); 8 gợi ý cũ đã chốt; mở QR nhanh, chế độ chữ to chưa chốt; nút "Tôi đã xuống xe", mã QR in cho con (`exit-confirm.md`, `age-verification.md`) |
| P08 | App Soát vé – POS offline (`mobile/pos`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Điểm nhấn đề tài; ngưỡng chuyển chế độ đã chốt ở `online-offline.md`; bán vé lẻ, biên lai hiện trên màn hình ở bản demo (đặc tả 8.8, 8.9); thêm sơ đồ lộ trình và chế độ đầu đọc cửa ra; máy mới phải được duyệt (đặc tả 8.19) |
| P09 | App Quầy (`mobile/counter`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Mốc 3; thay Web Quầy + NFC Bridge (đặc tả 8.6); 2026-12-21 thêm đổi thẻ lỗi, gợi ý nạp, tra cứu theo chuyến, phiếu hướng dẫn; 2026-12-22 thêm nhận bàn giao tiền ca; thẻ chỉ phát khi khách yêu cầu; tra cứu khách có lý do: `docs/03-rbac/` |
| P10 | Web Admin (`web/admin`) và backend `scheduling`, `reporting` | chưa làm | | `2026-12-22-ke-hoach-code.md` | Lịch chạy và điều độ: `docs/04-functions/timetable-dispatch.md`; menu theo vai trò và đơn vị; duyệt thay đổi: `change-approval.md`, duyệt xin nghỉ: `staff-app.md`; menu IT đơn vị, yêu cầu hỗ trợ: `support-ticket.md`; đơn vị vận tải, xe: `company-onboarding.md` |
| P11 | Kịch bản demo & báo cáo | đang làm | | `2026-12-22-ke-hoach-code.md` | Đã có các file tóm tắt cho báo cáo (`context/INDEX.md`); Demo tắt/bật mạng |
| P12 | Thiết kế UI & prototype Figma (28 màn) | đang làm | Claude Code | `2026-12-20-figma-prototype.md` | Giao diện "Kính trước" đã áp cho 246 khung (Web Admin phân biệt theo vai trò), người dùng đã duyệt, đã nối prototype; còn bấm thử, đo tương phản; logo, icon, màu đã xuất về `docs/07-ui-ux/` |
| P13 | App Nhân viên (`mobile/staff`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Mốc 3: `docs/04-functions/staff-app.md`, báo lỗi: `support-ticket.md` |
