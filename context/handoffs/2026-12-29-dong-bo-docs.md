## Đồng bộ docs với code và test toàn bộ trước khi viết báo cáo
- Ngày: 2026-12-29 · Gói: P01, P02, P11 · Trạng thái: xong, chưa commit

### Kết quả
- Đối chiếu tự động: 72 bảng, 684 cột (kiểu, để trống, khóa ngoại) với database thật; 297 endpoint; 200 mã lỗi; tham số chính sách; mọi link trong docs. Nay đều khớp.
- Lệch đã sửa: `TripOccupancy` ghi thừa hai cột, khoảng 20 cột ghi sai "để trống", `UserRoles` không có khóa chính, danh sách bảng theo module thiếu, Web Admin ghi có Leaflet, đăng ký ghi bắt buộc eKYC, việc định kỳ ghi sai.
- Thêm yêu cầu FR53–FR58, use case UC59–UC68 (báo xe đón, SOS, phản ánh, nộp ngân hàng, xác minh khiếu nại, duyệt CCCD) và vẽ lại sơ đồ.

### Kiểm tra
- Backend 640, database 23, api-client 82, web 49, app 251 (Hành khách 83, Soát vé 124, Quầy 20, Nhân viên 24): đạt hết. Typecheck, lint, build web, `check-config.sh` đạt.
- Bản sạch tách riêng dựng bằng một lệnh `tb.sh demo`, nạp dữ liệu 30 ngày: gọi 55 API đọc không tham số và 23 trên 30 API có tham số của Web Admin bằng 5 vai trò, không có lỗi 5xx; API cần đăng nhập đều chặn khi không có phiên. Đã xóa bản sạch.
- Chưa thử trên thiết bị thật: NFC, GPS ngoài đường, quét QR khi máy nằm ngang. Chưa có test tự động bấm giao diện.

### Còn lại, câu hỏi mở
- Đặc tả ghi báo cáo có bản đồ điểm sóng yếu, code chưa có: docs đã ghi "chưa làm". Cần người dùng quyết: làm, hay bỏ khỏi đặc tả.
- Tham số `DEVICE_PENDING_HOURS` có trong chính sách nhưng không chỗ nào dùng.
- Database dev có 2 tuyến mạng `TEST` và 6 tài khoản `u_...` do test để lại, nên xóa trước khi chụp màn hình cho báo cáo.

## Dữ liệu 30 ngày trên AWS (2026-12-29)
- Quy tắc ở [aws](../../docs/09-deployment/aws.md). Đã thử trên bản sạch ở máy (chạy hai lần, không còn tên thật trong database); mã số doanh nghiệp mẫu giữ nguyên.
- Máy dev vẫn dùng tên SaigonBus, Phương Trang.
