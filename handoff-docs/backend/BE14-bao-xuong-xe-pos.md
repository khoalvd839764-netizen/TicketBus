# BE14 · Báo xuống xe lên POS

Thuộc: P05 · Cần trước: BE07 · Quy tắc chung: [README](README.md)

- Làm: migration bảng `ExitSignals` ([ERD](../../docs/diagrams/erd/erd.md)), 3 API ở [moc-4 mục 1](../../docs/06-api/moc-4.md), việc định kỳ xóa sau 35 ngày (dùng `VEHICLE_POS_RETENTION_DAYS`).
- Quy tắc: [exit-confirm](../../docs/04-functions/exit-confirm.md) mục "Báo lên POS".
- Thêm tham số `EXIT_SIGNAL_TTL_S` vào `FarePolicies`.
- Không sửa `confirm_exit`: tín hiệu và hoàn tiền là hai đường độc lập.
- Xong khi: chỉ POS đang giữ ca của đúng chuyến nhận được; hai yêu cầu đồng thời chỉ tạo một tín hiệu; lượt của người khác bị từ chối; ví không đổi; tín hiệu quá hạn không trả về.
