# BE00 · Khung backend, gateway, đăng nhập, phiên và tài khoản

Thuộc: P02, P03 · Cần trước: DB01 · Quy tắc chung: [README](README.md)

- Khung backend & gateway: FastAPI, cấu hình `.env`, kết nối database (3 tài khoản riêng), lỗi RFC 9457, health check, `gateway/nginx.conf`, `docker-compose.yml`.
- `core/`: giao dịch, đối tượng phạm vi dữ liệu bắt buộc ở repository, `AuditLogs`, hẹn giờ, lưu tệp ([00-architecture](../../docs/00-architecture/README.md)); test tự động chặn module gọi ngược chiều (`NFR16`); kiểm quyền nhiều lớp ([08-security](../../docs/08-security/README.md)): API mặc định từ chối, endpoint chưa khai báo quyền thì ứng dụng không khởi động. Viết 1 luồng mẫu đủ 4 tầng (giải quyết TODO "file mẫu" ở `00-architecture`).
- Đăng nhập & tài khoản (`identity`): đăng nhập (mật khẩu Argon2 cho nhân viên, OTP giả lập cho khách), đặt lại mật khẩu, phiên lưu ở server và thời hạn ([08-security](../../docs/08-security/README.md)), 6 vai trò, tạo/sửa/khóa tài khoản, đổi số điện thoại có Quản lý đơn vị xác nhận, xem & đăng xuất phiên từ xa, audit log. Luật cấm tự thao tác, Admin thứ hai xác nhận, chuyển đơn vị, che số điện thoại ([03-rbac](../../docs/03-rbac/README.md)) viết ở `core` để mọi module dùng chung. eKYC làm ở [BE13](BE13-ekyc-uu-dai-tre-em.md).
- Hàm ghi thông báo trong `identity` (`Notifications`, danh sách ở [đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md)), để mọi gói sau gọi. API đọc thông báo ở [BE09](BE09-lich-chay-dieu-do-ho-tro-do-dong.md).
- Xong khi: `docker compose up` chạy backend, PostgreSQL, gateway và điện thoại cùng Wi-Fi gọi được health check; test đủ cặp vai trò × endpoint đã có; Quản lý đơn vị A không đọc được dữ liệu đơn vị B kể cả gọi thẳng API (trả 404); khóa tài khoản hoặc đăng xuất từ xa có hiệu lực ngay ở yêu cầu kế tiếp.
