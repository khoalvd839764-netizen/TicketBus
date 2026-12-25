## Giao diện App Nhân viên đồng bộ với App Hành khách
- Ngày: 2026-12-24 · Gói: P13, P07 · Công cụ: Claude Code · Trạng thái: xong, người dùng đã duyệt 2026-12-24

### Kết quả
Đổi giao diện mọi màn `mobile/staff`; quyết định, bảng mapping và nguồn ở [ui-ux](../../docs/07-ui-ux/README.md) mục "App Nhân viên: đồng bộ cách thiết kế". Không đổi API, quy tắc nghiệp vụ.
`Backdrop`, `FROSTED`, `MessageView` chuyển từ App Hành khách sang `ui-mobile`; `features/common/ui.tsx` của App Hành khách xuất lại.

### Kiểm tra
Typecheck hai app; test `mobile/staff` 18/18, `mobile/passenger` 62/62. APK trên máy tính bảng Xiaomi (nhân viên xe) và máy ảo 1080×2400 (nhân viên xe, `thungan.samco`). App Hành khách chưa build lại trên máy.

### Còn lại, rủi ro, câu hỏi mở
- Chưa vẽ lại Figma R/S/T/TA theo giao diện đã duyệt; chưa commit.
- Chưa thử: tài khoản kiêm hai vai trò, mất mạng trên máy, chữ hệ thống cỡ lớn.
- Máy ảo `emulator-5554` đang cài App Nhân viên, đăng nhập `thungan.samco`.
