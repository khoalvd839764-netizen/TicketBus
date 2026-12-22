# DB02 · Bảng và dữ liệu mẫu mốc 2–3

Thuộc: P02 · Cần trước: DB01 · Quy tắc chung: [README](README.md)

- 23 bảng mở rộng:
  - Giá, ưu đãi: `FareStopBands`, `TimeBands`, `Passes`, `PassRoutes`, `PassPrices`, `ChildPasses`, `CardApplications`.
  - Lịch, nhân sự: `Timetables`, `PlannedTrips`, `ShiftAssignmentTrips`, `StaffAbsences`, `PayRates`, `OpsSettings`.
  - Đơn vị vận tải: `CompanyContracts`, `ContractRoutes`, `Vehicles`.
  - Khác: `ChangeRequests`, `Complaints`, `ComplaintScans`, `SupportTickets`, `TripOccupancy`, `TripRatings`, `VehiclePositions`; thêm cột `gps_check`, `bus_distance_m` ở `ScanLogs`.
  - Thêm cột có khóa ngoại đã hoãn ở DB01: `WalletTransactions.complaint_id`, `WalletTransactions.pass_id`, `Trips.planned_trip_id`, `ScanLogs.child_pass_id` (đều được để trống, nên dữ liệu mốc 1 không phải sửa).
- Tách migration theo từng gói BE07–BE10, BE13 để làm tới đâu nâng tới đó; cấp quyền từng bảng như [DB01](DB01-postgres-bang-du-lieu-moc-1.md).
- Dữ liệu mẫu mốc 2–3: hợp đồng, xe (1 xe hết hạn phù hiệu), 1 đơn vị đang chờ đủ điều kiện, lịch chạy, ca cả tuần, đơn nghỉ, hồ sơ HSSV, khiếu nại, yêu cầu hỗ trợ, và lượt quét của tháng trước để báo cáo có số.
- Xong khi: nâng từ database đang có dữ liệu mốc 1 không mất dữ liệu; người duyệt khác người soạn được chặn ở database; chạy lại seed mốc 2–3 không tạo trùng.
