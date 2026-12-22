# DB02 · Bảng mốc 1

Thuộc: P02 · Cần trước: DB01 · Quy tắc chung: [README](README.md)

- Người và quyền: `TransportCompanies`, `Users`, `UserRoles`, `Devices`, `Sessions`, `OtpChallenges`, `AuditLogs`.
- Tiền: `Wallets`, `WalletTransactions`, `PaymentOrders`, `PhysicalCards`, `FareGroups`, `FareGroupPrices`, `FarePolicies`.
- Tuyến: `Routes`, `RouteVersions`, `Stops`, `RouteStops`.
- Vận hành: `ShiftAssignments`, `Shifts`, `Trips`, `ScanLogs`, `Blacklist`, `ReviewFlags`.
- Ràng buộc phải nằm ở database, không chỉ ở code: khóa duy nhất cho ID lượt quét (UUIDv7) và mã giao dịch nạp; khóa tuyến `network + ref`; người nhận tiền khác người nộp và khác người xử lý lệch; người xác nhận tài khoản khác người tạo.
- Đủ danh sách ràng buộc: [từ điển dữ liệu](../../docs/05-database/tu-dien-du-lieu.md) mục "Ràng buộc nhiều cột".
- Mỗi migration tạo bảng phải kèm lệnh cấp quyền cho tài khoản backend và báo cáo; bảng mới mặc định không có quyền nào.
- Bảng còn lại: [DB06](DB06-bang-mo-rong.md).
- Xong khi: chèn trùng ID lượt quét bị từ chối; sửa hoặc xóa `ScanLogs`, `WalletTransactions` bằng tài khoản của backend bị từ chối (ngoại lệ theo cột: [05-database](../../docs/05-database/README.md)).
