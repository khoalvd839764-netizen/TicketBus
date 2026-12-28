## Giao diện POS, App Nhân viên, App Quầy trên máy tính bảng
- Ngày: 2026-12-29 · Gói: P08, P09, P13 · Trạng thái: chờ người dùng thử trên máy tính bảng, chưa commit

### Kết quả
Ba app dùng được màn ngang, thanh điều hướng tráng gương cho Nhân viên và Quầy, đăng nhập làm lại. Quy tắc: [ui-ux](../../docs/07-ui-ux/README.md) mục "POS, App Nhân viên, App Quầy".

### Lỗi có thật đã sửa
- POS và Nhân viên: bàn phím mở thì nút che mất ô Mật khẩu.
- POS: lượt từ chối tự tắt sau 1,2 giây, không kịp bấm "Bán vé lẻ"; lượt miễn vé chọn sẵn lý do nên bấm nhầm là ghi.
- Quầy: đăng nhập nhầm ở màn Mở ca thì không đăng xuất được; lỗi "một ca tại một thời điểm" không nói cách xử lý.

### Điều người sau cần biết
- APK cho máy thử: build bằng `./gradlew assembleRelease` với `EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8080`, máy tính bảng cần `adb reverse tcp:8080 tcp:8080` sau mỗi lần cắm lại cáp. **Không** chạy `scripts/apk.sh collect` lúc này: APK trong `mobile/*/android` đang trỏ máy dev, sẽ ghi đè bản AWS ở `downloads/`.
- `agy` chạy không cần tự duyệt lệnh: `--mode accept-edits --sandbox`, dặn trong đề không gọi MCP và terminal, nếu không phiên dừng ngay.
- Bản giả lập: nút "QR hợp lệ" trong Công cụ thử báo "Mã QR không hợp lệ", chưa tìm nguyên nhân.

### Kiểm tra
Typecheck 4 app, lint, test POS 124, Nhân viên 24, Quầy 20 đạt. Xem trên máy ảo 1164×777dp (POS, Nhân viên, đăng nhập Quầy) và 360dp (POS đăng nhập); App Quầy trong ca xem trên máy tính bảng thật.

### Còn lại, rủi ro
- Chưa xem: chữ to 1,3; đầu đọc cửa ra màn ngang; App Nhân viên bản mới ở cỡ điện thoại; quét mã thật khi máy nằm ngang; pin khi giữ màn sáng.
- Đỏ hiện 5 giây chặn lượt quét kế tới khi chạm: cần người dùng thử xem có chậm hàng khách không.
- Database dev: thêm một phân công 29/12 cho `thungan.samco.01` (đang mở ca trên máy tính bảng). `thungan.samco` và `soatve.08` còn ca mở từ 24/12 trên máy cũ nên không mở ca mới được. `it.htx`, `thungan.htx` có mật khẩu khác `SEED_STAFF_PASSWORD`.

## Chuyển tab mượt, thanh App Nhân viên làm lại (nối thêm)
- Ngày: 2026-12-29 · Gói: P07, P09, P13 · Trạng thái: chờ người dùng thử, chưa commit

### Kết quả
App Nhân viên và App Hành khách trước đây hủy rồi dựng lại cả màn mỗi lần đổi tab; nay giữ sẵn. Quy tắc: [ui-ux](../../docs/07-ui-ux/README.md) cùng mục trên.

### Điều người sau cần biết
- Từ màn mở sâu về một tab thì dùng `router.dismissTo`, không dùng `replace` hay `push`: hai cách kia dựng thêm một nhóm tab nữa chồng lên.
- **Không** khai `unstable_settings.initialRouteName = "(tabs)"` ở layout gốc App Hành khách: nhóm tab sẽ nằm dưới màn đăng nhập, bấm Back phải hai lần mới thoát.
- Nhóm tab đặt `key` theo người đăng nhập để người sau không thấy dữ liệu người trước.
- App Quầy không dùng nhóm tab: mỗi màn tự vẽ thanh bên, `Stack` để `animation: "none"`, `GlassNav` nhớ kích thước và vị trí từ màn trước. Đổi lại thành `fade` thì cả thanh bên sẽ chớp.
- 469 trạm OSM không tên bị đặt "Gần Gần Gần… <trạm>": đã sửa `data/etl/build_seed_routes.py` và database máy dev. **Bản AWS còn sai**, phải dựng lại dữ liệu rồi `tb.sh load-routes`, hoặc chạy cùng câu cập nhật: `UPDATE stops SET name = regexp_replace(name, '^(Gần )+', 'Gần ') WHERE name LIKE 'Gần Gần%'`.

### Kiểm tra
Quay phim từng khung lúc đổi tab trên máy ảo (Nhân viên, Hành khách 1080×2400; Quầy 3200×2136): không dựng lại màn, không chồng chữ, bản đồ không tải lại. Back, đăng xuất, đổi tài khoản, khách chưa đăng nhập đúng. POS cỡ điện thoại đi hết một ca. Typecheck, lint, test bốn app đạt. Chưa đo trên máy thật.
