# Architecture

Trạng thái: đã chốt ở mức tổng quan; ranh giới module chốt 2026-12-22.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 6, 8, 9](../00-dac-ta-tong-quan.md). File này không chép lại, chỉ thêm chi tiết.

## Tóm tắt đã chốt
- N-Tier Client–Server (3-Tier + nginx API Gateway) qua RESTful API, triển khai Docker Compose.
- Client theo Online-First, Offline Fallback: xem [online-offline.md](online-offline.md).
- Backend Python FastAPI + SQLAlchemy, **Modular Monolith**; mỗi module theo Clean Architecture (`api → application → domain ← infrastructure`).
- 6 module, xem "Ranh giới module".
- 5 phần client: App Android React Native (Expo) `mobile/passenger` (Hành khách), `mobile/pos` (Soát vé, SQLite cục bộ cho offline dự phòng), `mobile/counter` (Quầy, chỉ online), `mobile/staff` (Nhân viên); Web React + Vite `web/admin` (Admin, có Leaflet).
- Database PostgreSQL.
- Sơ đồ kiến trúc lưu ở `docs/diagrams/architecture/` (Mermaid/PlantUML).

## Ranh giới module
Lý do chia: [đặc tả 8.23](../00-dac-ta-tong-quan.md).

| Module | Giữ bảng | Được gọi |
|---|---|---|
| `identity` | `TransportCompanies`, `Users`, `UserRoles`, `Devices`, `Sessions`, `OtpChallenges`, `Notifications`, `SupportTickets` | (không gọi module nào) |
| `route_crowding` | `Routes`, `RouteVersions`, `Stops`, `RouteStops`, `CompanyContracts`, `ContractRoutes`, `TripOccupancy`, `TripRatings`, `Places`, `RouteShapes` | `identity` |
| `fare_wallet` | `Wallets`, `WalletTransactions`, `PaymentOrders`, `PhysicalCards`, `Passes`, `PassRoutes`, `ChildPasses`, `CardApplications`, `FareGroups`, `FareGroupPrices`, `FareStopBands`, `PassPrices`, `TimeBands`, `FarePolicies`, `Blacklist` | `identity`, `route_crowding` |
| `scheduling` | `Vehicles`, `Timetables`, `PlannedTrips`, `ShiftAssignments`, `ShiftAssignmentTrips`, `StaffAbsences`, `PayRates`, `OpsSettings` | `identity`, `route_crowding` |
| `pos_ops` | `Shifts`, `Trips`, `VehiclePositions`, `ExitSignals`, `PickupRequests`, `PickupRequestLines`, `PickupRequestBuses`, `ScanLogs`, `ReviewFlags`, `Complaints`, `ComplaintScans` | cả 4 module trên |
| `reporting` | (không có) | chỉ đọc bảng của mọi module bằng SQL |

- Chỉ gọi theo chiều trong bảng, qua tầng `application`, không gọi ngược. `reporting` là ngoại lệ duy nhất được đọc bảng của module khác, và không được ghi.
- Quét vé, trừ tiền, ghi nợ, chặn nằm trong **một giao dịch database**; use case của `pos_ops` mở giao dịch.
- `pos_ops` báo ngược bằng cách gọi xuống: mở ca, kết ca, bắt đầu chuyến thì báo `scheduling` cập nhật trạng thái phân công và ghép chuyến dự kiến; mỗi lượt lên thì báo `route_crowding` cập nhật độ đông. Lịch sử lượt để tính trần và chuyển tuyến do `pos_ops` truyền vào khi gọi tính giá.
- `core/` giữ phần mọi module dùng: cấu hình, giao dịch, phạm vi dữ liệu, `AuditLogs`, `ChangeRequests`, hẹn giờ, lưu tệp. Module đăng ký hàm "áp thay đổi" theo `kind` với `core` lúc khởi động, nên `core` không import module.

**Lọc theo đơn vị:** `core` tạo đối tượng phạm vi (người, vai trò, đơn vị) từ phiên; mọi repository có dữ liệu của đơn vị bắt buộc nhận nó làm tham số. Không dùng Row-Level Security của PostgreSQL: khó gỡ lỗi, và ví dùng chung toàn hệ thống nên vẫn cần ngoại lệ (rủi ro chấp nhận: [08-security](../08-security/README.md)). `reporting` không có repository của module khác nên mọi truy vấn phải đi qua một hàm chung nhận đối tượng phạm vi; thiếu phạm vi thì báo lỗi, không trả dữ liệu. Vai trò xem toàn hệ thống cũng phải truyền phạm vi "toàn hệ thống" rõ ràng.

**Việc định kỳ** ([đặc tả 8.25](../00-dac-ta-tong-quan.md)): nhắc ưu đãi HSSV sắp hết hạn, đóng đơn nghỉ quá giờ, nhắc hợp đồng và phù hiệu xe sắp hết hạn, kích hoạt đơn vị tới ngày hợp đồng, hỏi lại lệnh nạp treo, tìm dấu hiệu nghi vấn theo ngày, xóa vị trí xe quá 35 ngày.

**Tệp ảnh** (ảnh CCCD của eKYC, giấy tờ HSSV, giấy phép và hợp đồng đơn vị vận tải): lưu ở volume Docker, chỉ tải qua API có kiểm quyền.

## App Quầy đọc thẻ NFC
- Lý do chọn app thay Web Quầy + NFC Bridge: [đặc tả 8.6](../00-dac-ta-tong-quan.md).
- Thẻ là mã định danh: app chỉ đọc mã thẻ bằng `react-native-nfc-manager` để gắn với tài khoản; không ghi dữ liệu xuống chip ([online-offline.md – Thẻ NFC](online-offline.md)).
- Nút "giả lập chạm thẻ" khi demo.

## Cần làm chi tiết
- Khung: `backend/app/modules/<module>/{api,application,domain,infrastructure}`, phần dùng chung ở `backend/app/core/` (cây chi tiết: `README.md` ở gốc).
- File mẫu 4 tầng (`api → application → domain ← infrastructure`): xem `backend/app/modules/identity/`.
- TODO: ADR cho các quyết định chính (Modular Monolith thay vì microservices; app native thay PWA; ECDSA ký QR trên thiết bị; App Quầy thay Web Quầy + NFC Bridge).
- TODO: cách quản lý khóa AES DESFire EV3 khi triển khai thật (không cần cho demo).
- TODO: quy ước code (lint/format cho Python và TypeScript).

## File con
- [kien-truc-tech-stack.md](kien-truc-tech-stack.md): kiến trúc, module, công nghệ và lý do chọn, kèm sơ đồ (dùng cho báo cáo).
- [online-offline.md](online-offline.md): chuyển chế độ, đồng bộ, ghi nhận khi offline, thẻ NFC, phương án không chọn.
