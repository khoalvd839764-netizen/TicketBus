# BE00 · Khung backend và gateway

Thuộc: P02, P03 · Cần trước: DB01 · Quy tắc chung: [README](README.md)

- Làm: ứng dụng FastAPI, cấu hình từ `.env`, kết nối database, lỗi theo RFC 9457, health check, `gateway/nginx.conf`, `docker-compose.yml`.
- `core/`: giao dịch, phạm vi dữ liệu, `AuditLogs`, hẹn giờ, lưu tệp ([00-architecture](../../docs/00-architecture/README.md)). Có test chặn module gọi ngược chiều.
- Kiểm quyền nhiều lớp ([08-security](../../docs/08-security/README.md)): API mặc định từ chối, endpoint chưa khai báo quyền thì ứng dụng không khởi động; đối tượng phạm vi bắt buộc ở repository.
- Viết một luồng mẫu đủ 4 tầng để các module làm theo; giải quyết TODO "file mẫu" ở [00-architecture](../../docs/00-architecture/README.md).
- Xong khi: `docker compose up` chạy backend, database, gateway; điện thoại cùng Wi-Fi gọi được health check qua gateway.
