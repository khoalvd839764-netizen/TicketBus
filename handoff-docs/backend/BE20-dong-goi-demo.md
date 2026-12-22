# BE20 · Đóng gói và chạy demo

Thuộc: P02, P11 · Cần trước: BE09, BE10, FE12, FE15 · Quy tắc chung: [README](README.md)

- Làm: hoàn chỉnh `docker-compose.yml` (backend, PostgreSQL, Web Admin, nginx, volume ảnh), lệnh nạp dữ liệu mẫu, `.env.example` chỉ có tên biến, cách build APK và trỏ địa chỉ gateway trong mạng LAN. Giải quyết các TODO ở [09-deployment](../../docs/09-deployment/README.md) và ghi lệnh vào `context/INDEX.md`.
- Mốc 2, 3 chỉ thêm app mới vào cùng quy trình, không làm lại.
- Xong khi: máy sạch chạy một lệnh là đủ hệ thống có dữ liệu; APK cài lên điện thoại thật gọi được backend qua Wi-Fi, không cần Internet trừ nền bản đồ.
