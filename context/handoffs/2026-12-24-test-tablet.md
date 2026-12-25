## Test App Hành khách trên máy tính bảng: lỗi, thêm tuyến, màn chờ
- Ngày: 2026-12-24 · Gói: P07, P05, P04 · Trạng thái: còn lỗi trang chủ chưa sửa

### Lỗi cần sửa (chờ người dùng test xong)
- **`Modal` của React Native sai chỗ khi app ở cửa sổ nổi:** nó lấy kích thước cả màn hình, tấm neo đáy rơi ra ngoài. App khách đã thay bằng `BottomPanel`; còn `PendingOpOverlay` (Quầy), `DateField` (Nhân viên).
- **Trang chủ, thiếu tiến độ trần ngày (khung H1):** `get_passenger_home` luôn trả `daily_cap: None`.
- **Trang chủ, thiếu thẻ vé tháng đang dùng (khung H1):** `home.tsx` không truyền `pass` cho `HomeScreen`.

### Đã làm
- Màn chờ mới, cách dùng: [07-ui-ux](../../docs/07-ui-ux/README.md). `LoadingView` có `slowMessage` riêng cho từng màn, đừng báo "mạng chậm" khi chờ việc khác (cổng thanh toán, kho khóa).
- Chi tiết tuyến có bản đồ; Tìm đường có nút "Xem đường tuyến" mở thẳng chiều đi và đánh dấu trạm lên, trạm xuống.
- Tìm đường có hoạt ảnh lộ trình và màn "Bắt đầu đi": [journey-planning](../../docs/04-functions/journey-planning.md). Thử trọn lộ trình tuyến 43 trên máy ảo với GPS giả lập đạt; **chưa đi thử ngoài đường**, chưa đi hết lộ trình có chuyển tuyến.
- `RoutesMap` dựng lại cả trang khi đổi lộ trình; lệnh gửi vào bản đồ phải gắn với số lần `tour_ready`, dùng cờ đúng/sai thì mất hoạt ảnh sau khi đổi phương án.
- Leaflet bỏ qua lệnh `fitBounds` khi đang phóng dở, nên lần căn khung đầu phải đặt `animate: false`.
- Màn khởi động của Android đặt ở plugin `expo-splash-screen` trong `app.json`; đổi thì phải `prebuild`.

### Đã nạp thêm tuyến
- Người dùng tìm tuyến 43 không ra, chốt nạp hết: database dev có thêm 175 tuyến. Cách nạp, giá mẫu và tuyến bị bỏ: [05-database](../../docs/05-database/README.md).
- Kiểm tra: nạp hai lần trên `db_test` không trùng; tìm đường 10 lượt qua gateway phần lớn dưới 1 giây, lần đầu sau khi dữ liệu tuyến đổi mất 5,7 giây (dựng lại bộ nhớ đệm). Test database đạt; test backend chưa chạy lại vì không sửa code backend.
- Rủi ro: số tuyến trùng giữa các mạng (03, 04, 07, 15, 20, 22 ở TP.HCM và Bình Dương hoặc Đồng Nai), app chỉ hiện số tuyến nên dễ nhầm. Ô chọn tuyến ở Xem trước giá và Mua vé tháng nay ghi kèm tên tuyến và có ô tìm; danh sách tuyến hay đi, mã QR thì chưa.

### Câu hỏi mở
- Có đưa ô tìm đường và chuông thông báo lên trang chủ không? Figma H1 không có; hiện phải vào tab Tuyến và Tài khoản.

### Môi trường test
- Bốn APK release gọi `http://127.0.0.1:8080` qua cáp: cần `adb reverse tcp:8080 tcp:8080`, chạy lại mỗi khi cắm lại cáp.
- Mật khẩu `soatve.08`, `thungan.samco`, `it.samco` ở database dev đã đặt lại, nằm ở `SEED_STAFF_PASSWORD` trong `.env` trên máy.
