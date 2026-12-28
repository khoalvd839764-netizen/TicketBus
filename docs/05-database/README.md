# Database

Trạng thái: danh sách bảng đã chốt; ERD đủ cột, cập nhật 2026-12-22.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 5, 7](../00-dac-ta-tong-quan.md).

## Đã chốt
- PostgreSQL trên server; SQLite trên App Soát vé – POS (offline).
- 9 bảng cốt lõi: `Users`, `Wallets`, `PhysicalCards`, `Routes`, `Stops`, `RouteStops`, `Shifts`, `ScanLogs`, `Blacklist`.
- Bảng bổ sung: `FareGroups`, `FareGroupPrices`, `RouteVersions`, `PassPrices`, `FarePolicies`, `FareStopBands` (thay `FareZones`, [đặc tả 8.14](../00-dac-ta-tong-quan.md)), `TimeBands`, `Passes`, `WalletTransactions`, `CardApplications`.
- Số dư ví = tổng `WalletTransactions`, không cộng trừ trực tiếp.
- `ScanLogs`, `WalletTransactions`, `AuditLogs` chỉ thêm. Tài khoản database của backend không có quyền sửa, xóa; riêng `ScanLogs.matched_on_id` được cấp quyền sửa theo cột, vì lượt xuống có thể về trước lượt lên.
- Ba tài khoản database (chốt 2026-12-22), chuỗi kết nối riêng, không tài khoản nào là superuser:
  - Migration: chủ của bảng, chỉ dùng khi chạy Alembic.
  - Backend: đọc, ghi theo quyền được cấp từng bảng; không phải chủ bảng, để không tự cấp lại được quyền sửa, xóa.
  - Báo cáo: chỉ đọc, dùng cho module `reporting`; không đọc được `Sessions`, `OtpChallenges`, cột `Users.password_hash` và `Devices.hmac_key_enc` (cấp quyền đọc theo cột).
- Khóa tuyến là `network + ref`.
- Bảng giá có hiệu lực theo thời kỳ (`valid_from/valid_to`).

## Cần làm
- ERD đủ cột: [docs/diagrams/erd/erd.md](../diagrams/erd/erd.md) (Mermaid). Thêm so với đặc tả: `Devices`, `UserRoles`, `ShiftAssignments`, `AuditLogs`, `PassRoutes`. Lịch chạy (2026-12-21): `Timetables`, `PlannedTrips`, `ShiftAssignmentTrips`, `StaffAbsences`, `OpsSettings`. Vai trò và đơn vị (2026-12-22): `TransportCompanies`, `ChangeRequests`, `PayRates`. Trẻ em: `ChildPasses`. Yêu cầu hỗ trợ kỹ thuật: `SupportTickets`. Theo giao diện (2026-12-22): `Sessions`, `OtpChallenges`, `Notifications`, `PaymentOrders`, `ReviewFlags`, `ComplaintScans`, `TripOccupancy`, `TripRatings`. Đối chiếu khách xuống xe: `VehiclePositions`. Mốc 4 (2026-12-24): `ExitSignals` (migration `0019`), `Places`, `RouteShapes` (`0021`). Cột `users.concession_since` (`0024`), bảng `Incidents` cho SOS (`0025`). Đơn vị vận tải: `CompanyContracts`, `ContractRoutes`, `Vehicles`. Bảng nào thuộc module nào: [00-architecture](../00-architecture/README.md).
- SQLite trên POS và đầu đọc cửa ra: [sqlite-pos](sqlite-pos.md).
- Khóa idempotency của `ScanLogs` là UUIDv7 sinh trên POS (xem `docs/00-architecture/online-offline.md`).
- Migration bằng Alembic; seed bằng script Python: 5 tuyến demo (01, 08, 19, 53, 150) lấy từ `data/processed/seed_routes.json` (sinh bằng `data/etl/build_seed_routes.py`; **không** dùng `routes.json` để nạp trạm vì thứ tự trạm sai và không có tên), 2 đơn vị vận tải mẫu, mỗi vai trò và mỗi phạm vi Quản lý một tài khoản mẫu, riêng Admin 2 và Quản lý đơn vị 2 mỗi đơn vị ([03-rbac](../03-rbac/README.md)).
- Các tuyến OSM còn lại: `data/processed/more_routes.json.gz` (sinh bằng `data/etl/build_more_routes.py`), nạp riêng bằng `bash scripts/tb.sh load-routes`, không nằm trong seed mặc định. **Giá mẫu**: đồng giá nhóm "Nội thành TP.HCM", đơn vị SaigonBus, kể cả tuyến đi tỉnh. Không nạp tuyến 46, 62-7 (sai thứ tự trạm); tuyến 23, 30, 64, 84, 85, 104 và Bình Dương 02, 04 chỉ có một chiều.
- `Places` nạp bằng script riêng, không nằm trong seed chung: gần 380.000 dòng làm chậm mọi lần dựng database test. Kho Overture chỉ giữ vài bản phát hành gần nhất nên phải giữ lại file đã tải (không commit).
- TODO: chỉ mục.

## File con

- [tu-dien-du-lieu.md](tu-dien-du-lieu.md): kiểu, khóa, ý nghĩa từng cột và ràng buộc nhiều cột; sinh từ ERD.
- [sqlite-pos.md](sqlite-pos.md): bảng trên POS và đầu đọc cửa ra, quy tắc ghi, nâng phiên bản.
- [mo-hinh-cot-loi.md](mo-hinh-cot-loi.md): thực thể và quan hệ chính (dùng cho báo cáo).
