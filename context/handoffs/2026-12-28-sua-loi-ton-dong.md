## Sửa lỗi QA và lỗi handoff còn tồn đọng
- Ngày: 2026-12-28 · Gói: P02–P11, P13 · Trạng thái: xong code, chưa commit, chờ [test tay](../test-tay-2026-12-28.md)

### Kết quả
- Xong: `BUG-019`, `020`, `022`, `025`–`029`, `031`, `032`, `036`, `038`, `039`, `047`, `053` (báo Online sai), `056`, `057`, `063`, `064`, `069`, `070`, `072`, `076`, `078`, `079`, `080`. Mô tả gốc: [plan-bigupdate](../plan-bigupdate-qa-300tc.md).
- Lỗi trong handoff cũ: khóa riêng cho từng việc định kỳ, test chập chờn, xóa ảnh CCCD cũ khi nộp lại, web tràn ngang ở 390 px, mã nội bộ trên giao diện, đăng nhập quầy ở bản giả lập.
- Migration `0037_qa_followups` (gồm bảng `login_attempts`, `record_attachments`). Database dev đã lên `0037`, sao lưu trước đó ở `backups/ticketbus-20261228-185111.dump`.

### Quyết định và lý do
- `BUG-019`: chỉ nhập CSV; không thêm `EXACT_TIMES` vì trùng chế độ `LIST` có sẵn.
- Ảnh đính kèm tối đa 7 MB mỗi lần gửi vì gateway nhận 10 MB và base64 làm nặng thêm 1/3.
- Dọn tệp theo giao dịch phải dùng `on_transaction_end` (`backend/app/core/storage.py`); `event.listen(..., once=True)` trực tiếp có thể xóa tệp đã lưu.
- Bổ sung cùng ngày: POS báo phần trăm pin (`expo-battery`); App Hành khách, Nhân viên chọn ảnh từ thư viện (`expo-image-picker`); app và web tự thu ảnh về cạnh dài 1600 px, JPEG (`expo-image-manipulator`).
- App Nhân viên thêm `react-native-vision-camera` (đã dùng ở ba app kia) để chụp ảnh.

### Kiểm tra
- Backend 613, database 15, api-client 76, web 46, bốn app 236: đạt hết. Typecheck, lint đạt.
- Web nối backend thật: gọi mọi API đọc với Admin, Trung tâm, Quản lý đơn vị, IT, không có lỗi 500. Chưa bấm các nút ghi dữ liệu trên backend thật.
- Bản giả lập: 55 trang ở 390 px không tràn, không lỗi.
- Máy ảo: 4 app mở được, không văng; App Nhân viên chọn ảnh từ thư viện, nén, gửi kèm báo lỗi, server nhận đúng chiều; App Hành khách mở Khiếu nại từ Tài khoản. Chưa thử trên máy thật: pin POS, camera, quét QR ở quầy, GPS, tạm khóa máy.

### Còn lại, rủi ro, câu hỏi mở
- Không làm: `BUG-018` (theo [plan-sua-tuyen](../plan-sua-tuyen-tren-ban-do.md)); `BUG-065`, `BUG-066` trái docs; `BUG-016`, `BUG-045`, in nhiệt của `BUG-049`, `BUG-084` đã chốt giữ nguyên.
- Mock: Điều độ và Phân ca tuần vẫn dùng hai bộ dữ liệu khác nhau (chỉ ảnh hưởng bản giả lập).
- PNG nền trong suốt chọn trên app sẽ thành nền đen sau khi nén (thư viện không tô nền được); web không bị.
- Đầu đọc cửa ra chưa có API báo tình trạng máy nên không báo pin.
- Đầu đọc cửa ra bị tạm khóa giữ lượt trên máy, chỉ gửi bù sau khi IT mở khóa.
- APK trong `downloads/` trỏ về máy dev qua Wi-Fi, **không chạy `apk.sh upload`**. APK trỏ về AWS ở `backups/apk-aws-20261228/`.
