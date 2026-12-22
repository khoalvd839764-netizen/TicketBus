# DB06 · Bảng mốc 2 và 3

Thuộc: P02 · Cần trước: DB02 · Quy tắc chung: [README](README.md)

- Giá, ưu đãi: `FareStopBands`, `TimeBands`, `Passes`, `PassRoutes`, `PassPrices`, `ChildPasses`, `CardApplications`.
- Lịch, nhân sự: `Timetables`, `PlannedTrips`, `ShiftAssignmentTrips`, `StaffAbsences`, `PayRates`, `OpsSettings`.
- Đơn vị vận tải: `CompanyContracts`, `ContractRoutes`, `Vehicles`.
- Khác: `ChangeRequests`, `Complaints`, `ComplaintScans`, `SupportTickets`, `Notifications`, `TripOccupancy`, `TripRatings`, `VehiclePositions`; cột `gps_check`, `bus_distance_m` ở `ScanLogs`.
- Tách migration theo từng gói BE11–BE15, BE17 (thứ tự BE15 trước) để làm tới đâu nâng tới đó.
- Cấp quyền cho từng bảng như [DB02](DB02-bang-cot-loi.md).
- Xong khi: nâng từ database đang có dữ liệu mốc 1 không mất dữ liệu; người duyệt khác người soạn được chặn ở database.
