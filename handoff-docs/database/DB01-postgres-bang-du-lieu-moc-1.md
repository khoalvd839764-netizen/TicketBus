# DB01 · PostgreSQL, bảng mốc 1 và dữ liệu mẫu

Thuộc: P02 · Quy tắc chung: [README](README.md)

- Hạ tầng theo [docker](../../docs/09-deployment/docker.md) (dòng DB01 ở mục "Chia theo gói"): dịch vụ PostgreSQL trong Docker Compose, khung Alembic ở `db/migrations`, tên biến kết nối trong `.env.example` (không ghi giá trị thật). Tạo ba tài khoản `migration`, `backend`, `báo cáo` ([05-database](../../docs/05-database/README.md)); Alembic chạy bằng tài khoản migration.
- Đã có sẵn: dịch vụ `db`, `db_test`, ba tài khoản, `tb.sh`. Còn lại của gói: Alembic, 25 bảng, cấp quyền, dữ liệu mẫu, dịch vụ `migrate`, `seed`.
- 25 bảng mốc 1:
  - Người và quyền: `TransportCompanies`, `Users`, `UserRoles`, `Devices`, `Sessions`, `OtpChallenges`, `Notifications`, `AuditLogs`.
  - Tiền: `Wallets`, `WalletTransactions`, `PaymentOrders`, `PhysicalCards`, `FareGroups`, `FareGroupPrices`, `FarePolicies`.
  - Tuyến: `Routes`, `RouteVersions`, `Stops`, `RouteStops`.
  - Vận hành: `ShiftAssignments`, `Shifts`, `Trips`, `ScanLogs`, `Blacklist`, `ReviewFlags`.
- **Chưa tạo ở mốc 1**, vì trỏ tới bảng của [DB02](DB02-bang-du-lieu-moc-2-3.md): `WalletTransactions.complaint_id`, `WalletTransactions.pass_id`, `Trips.planned_trip_id`, `ScanLogs.child_pass_id`. Ràng buộc nhắc tới bảng mốc 2 cũng để DB02 thêm.
- Ràng buộc ở database: khóa duy nhất cho ID lượt quét (UUIDv7) và mã giao dịch nạp; khóa tuyến `network + ref`; người nhận tiền khác người nộp và khác người xử lý lệch; người xác nhận tài khoản khác người tạo. Đủ danh sách ràng buộc: [từ điển dữ liệu](../../docs/05-database/tu-dien-du-lieu.md) mục "Ràng buộc nhiều cột".
- Mỗi migration tạo bảng phải kèm lệnh cấp quyền cho tài khoản backend và báo cáo; bảng mới mặc định không có quyền nào.
- Dữ liệu mẫu mốc 1: 5 tuyến demo (01, 08, 19, 53, 150) từ `data/processed/seed_routes.json` (585 dòng `RouteStops`, 445 trạm; ba trạm không có tên trên OSM được đặt tên tạm), 2 đơn vị vận tải hoạt động, tài khoản theo vai trò (gồm 2 Admin và 2 Quản lý mỗi đơn vị), khách mẫu đã xác thực danh tính (trừ 1 người), khách đủ tiền / 0đ / đang nợ, 1 thẻ NFC bị khóa, 1 máy POS chờ duyệt, ca phân hôm nay; mỗi tuyến 1 phiên bản cách tính, 1 nhóm giá có 2 mức giá ở 2 thời kỳ để thử lượt offline về sau ngày đổi giá. Mật khẩu mẫu sinh khi chạy, không ghi vào repo hay docs.
- Xong khi: máy sạch chạy `tb.sh init` rồi `tb.sh dev` là có database và dữ liệu, `reset` phải xác nhận mới xóa, nâng/hạ migration được; chạy lại seed không tạo trùng, ngày ca luôn là hôm nay; chèn trùng ID lượt quét bị từ chối; sửa/xóa `ScanLogs`, `WalletTransactions` bằng tài khoản backend bị từ chối (ngoại lệ theo cột: [05-database](../../docs/05-database/README.md)).
