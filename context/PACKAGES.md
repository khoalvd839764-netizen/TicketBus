# Gói công việc chính

Trạng thái: `chưa làm`, `đang làm`, `chờ review`, `xong`, `bị chặn`.
Trước khi bắt đầu một gói, ghi `đang làm` để AI khác không làm trùng.
Dự án một người: cột "Đang giữ" ghi công cụ AI / phiên đang làm (vd `Claude Code`, `Codex`).

Mỗi gói P chia thành gói nhỏ (FE, BE, DB, TS, TL) kèm trạng thái riêng ở [handoff-docs](../handoff-docs/README.md).

| ID | Gói công việc | Trạng thái | Đang giữ | Handoff mới nhất | Ghi chú |
|---|---|---|---|---|---|
| P01 | Đặc tả & UML (Use Case, ERD, Sequence, kiến trúc) | đang làm | | `2026-12-22-fe01.md` | 2026-12-22: 6 vai trò (thêm IT đơn vị), Quản lý theo đơn vị vận tải (đặc tả mục 3, 8.17–8.22), toàn hệ thống, 6 module, đơn vị vận tải (đặc tả 8.9, 8.23–8.26); Đặc tả, RBAC, online/offline đã chốt; 2026-12-21: POS cầm tay + đầu đọc cửa ra, giá bậc số trạm (đặc tả 8.13–8.15); đã viết 15 chức năng (`docs/04-functions/`) và ERD (`docs/diagrams/erd/`), theo mô hình "Ghi nhận khi offline"; đã có Use Case (`docs/diagrams/usecase/`); đã viết hợp đồng API mốc 1 (`docs/06-api/moc-1.md`, FE01 xong); bước tiếp: sơ đồ tuần tự, trạng thái, lớp, BFD, DFD (gói TL01–TL03), endpoint mốc 2–3 (FE08) |
| P02 | Hạ tầng: Docker Compose, nginx, PostgreSQL, migration/seed | đang làm | | `2026-12-23-dot-6.md` | Đợt 6 (DB02 phần BE07 & BE13): migration `0008`–`0010`, `seed_m2_be07_be13.py` chạy cùng seed; còn bảng BE08–BE10 |
| P03 | Backend `identity` (đơn vị vận tải, tài khoản, phiên, thiết bị, thông báo, hỗ trợ) | đang làm | | `2026-12-23-dot-6.md` | Đợt 6: eKYC giả lập (không lưu ảnh CCCD/khuôn mặt), hồ sơ HSSV (ảnh qua API kiểm quyền), mã QR trẻ em, thông báo, `reveal-phone` có `AuditLogs`; đã review và sửa; còn hỗ trợ (BE09) |
| P04 | Backend `fare_wallet` (ví, sổ cái, tính giá, vé kỳ, thẻ, nợ, chặn) | đang làm | | `2026-12-23-dot-6.md` | Đợt 6: giá bậc trạm, thấp điểm, ưu đãi, chuyển tuyến, trần ngày/tuần, vé kỳ, hủy vé chưa kích hoạt, xem trước giá, xác nhận xuống & hoàn chênh, API thẻ N2 có OTP; đã nghiệm thu code, tính lại khi lượt offline về muộn (BE07 xong) |
| P05 | Backend `pos_ops` (ca, chuyến, quét, đồng bộ idempotent, nghi vấn, đối soát, khiếu nại) | đang làm | | `2026-12-23-dot-6.md` | Đợt 5 xong (BE05): đối soát ca, nghi vấn, ca của máy đứt chuỗi không tự khớp; đợt 6 (BE13 xong): vị trí xe, trẻ em, chống khai khống; còn khiếu nại (BE08) |
| P06 | Backend `route_crowding` + ETL OSM | đang làm | | `2026-12-22-dot-2.md` | Đã có ETL, demo bản đồ và API công khai tuyến/trạm (`BE01` chờ máy thật); thêm độ đông ở `BE09`, hợp đồng giao tuyến: `company-onboarding.md` |
| P07 | App Hành khách (`mobile/passenger`) | đang làm | | `2026-12-23-dot-6.md` | Đợt 6 (FE08): thêm màn tuyến/xem trước giá, vé kỳ, xác nhận xuống (GPS giả chỉ khi `__DEV__`), thẻ NFC + báo mất OTP, vé cho con, HSSV, eKYC giả lập, thông báo, trợ giúp, khiếu nại; xuống xe đo GPS thật và có ký; còn so Figma, kiểm máy thật |
| P08 | App Soát vé – POS offline (`mobile/pos`) | đang làm | | `2026-12-23-dot-6.md` | Đợt 4 xong (FE05 chờ kiểm máy thật): SQLite, mất mạng, máy thu hồi gửi nốt, kiểm QR tại máy, GPS, code đọc NFC; đợt 6: vị trí xe, mã trẻ em, trẻ đi kèm, giá vé lẻ theo chiều; chờ kiểm máy thật |
| P09 | App Quầy (`mobile/counter`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Mốc 3; thay Web Quầy + NFC Bridge (đặc tả 8.6); 2026-12-21 thêm đổi thẻ lỗi, gợi ý nạp, tra cứu theo chuyến, phiếu hướng dẫn; 2026-12-22 thêm nhận bàn giao tiền ca; thẻ chỉ phát khi khách yêu cầu; tra cứu khách có lý do: `docs/03-rbac/` |
| P10 | Web Admin (`web/admin`) và backend `scheduling`, `reporting` | đang làm | | `2026-12-23-dot-5.md` | Đợt 5 xong (FE07): tổng quan, đối soát, thẻ/chặn/nợ, nghi vấn, báo cáo với server thật; còn FE09, FE10, BE09, BE10 |
| P11 | Kịch bản demo & báo cáo | đang làm | | `2026-12-23-dot-5.md` | TS02, TS03 chờ kiểm trên hai điện thoại thật; luồng demo tắt/bật mạng đã chạy trên cụm riêng và máy ảo |
| P12 | Thiết kế UI & prototype Figma (28 màn) | đang làm | Claude Code | `2026-12-20-figma-prototype.md` | Giao diện "Kính trước" đã áp cho 246 khung (Web Admin phân biệt theo vai trò), người dùng đã duyệt, đã nối prototype; còn bấm thử, đo tương phản; logo, icon, màu đã xuất về `docs/07-ui-ux/` |
| P13 | App Nhân viên (`mobile/staff`) | chưa làm | | `2026-12-22-ke-hoach-code.md` | Mốc 3: `docs/04-functions/staff-app.md`, báo lỗi: `support-ticket.md` |
