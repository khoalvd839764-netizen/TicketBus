# BE01 · Đăng nhập, phiên, tài khoản

Thuộc: P03 · Cần trước: BE00, DB02 · Quy tắc chung: [README](README.md)

- Làm: đăng nhập (mật khẩu cho nhân viên, OTP cho khách), đặt lại mật khẩu, phiên lưu ở server và thời hạn ([08-security](../../docs/08-security/README.md)), 6 vai trò, tạo/sửa/khóa tài khoản, đổi số điện thoại có Quản lý đơn vị xác nhận, xem và đăng xuất phiên từ xa, audit log.
- Luật cấm tự thao tác, Admin thứ hai xác nhận, chuyển đơn vị, che số điện thoại: [03-rbac](../../docs/03-rbac/README.md) mục "Quy tắc". Viết ở `core` để mọi module dùng chung.
- OTP là giả lập. eKYC ở [BE12](BE12-uu-dai-tre-em.md).
- Phục vụ: FE03, FE04, FE06, FE07.
- Xong khi: test đủ cặp vai trò × endpoint; Quản lý đơn vị A không đọc được dữ liệu đơn vị B kể cả gọi thẳng API; khóa tài khoản hoặc đăng xuất từ xa thì yêu cầu kế tiếp bị từ chối.
