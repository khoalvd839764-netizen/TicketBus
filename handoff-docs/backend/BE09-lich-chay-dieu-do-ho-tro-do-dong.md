# BE09 · Lịch chạy, phân ca tuần, điều độ, hỗ trợ và độ đông

Thuộc: P03, P06, P10 · Cần trước: BE03, DB02 · Quy tắc chung: [README](README.md)

- Lịch chạy & điều độ (`scheduling`): lịch chạy, sinh ca, kiểm ràng buộc, điều độ trong ngày, người thay, kế hoạch so với thực tế ([timetable-dispatch](../../docs/04-functions/timetable-dispatch.md)); duyệt đơn nghỉ, đơn giá lương ([staff-app](../../docs/04-functions/staff-app.md)); báo cáo đúng lịch. Ràng buộc xe hết phù hiệu, ngày ngoài hợp đồng thêm ở [BE10](BE10-don-vi-van-tai.md) (tạm dùng biển số nhập tay). Nhập/xuất GTFS làm sau cùng (Figma chưa có màn).
- Thông báo, hỗ trợ & độ đông (`identity`, `route_crowding`): API đọc/đánh dấu thông báo cho khách (hàm ghi đã có ở [BE00](BE00-khung-dang-nhap-tai-khoan.md)); yêu cầu hỗ trợ kỹ thuật ([support-ticket](../../docs/04-functions/support-ticket.md)); độ đông ước tính theo lượt lên của chuyến đang chạy (ngưỡng Vắng/Vừa/Đông cấu hình được) và đánh giá của khách.
- Xong khi: đạt tiêu chí của `timetable-dispatch`, `staff-app` (phần duyệt/đơn giá), `support-ticket`; khách mở app thấy thông báo và độ đông ước tính.
