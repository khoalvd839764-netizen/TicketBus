# BE06 · Đóng gói và chạy demo

Thuộc: P02, P11 · Cần trước: BE05, FE05, FE07 · Quy tắc chung: [README](README.md)

- Làm: hoàn chỉnh phần Docker còn lại theo [docker](../../docs/09-deployment/docker.md) (`demo`, `backup`, `restore`), quy trình build APK và trỏ địa chỉ gateway trong mạng LAN. Giải quyết các TODO ở [09-deployment](../../docs/09-deployment/README.md) và ghi lệnh vào `context/INDEX.md`.
- Mốc 2, 3 chỉ thêm APK mới vào cùng quy trình, không làm lại.
- Xong khi: máy sạch chạy `tb.sh init` rồi `tb.sh demo` là đủ hệ thống có dữ liệu; sao lưu rồi khôi phục ra đúng dữ liệu; tắt Internet vẫn bật được; APK cài lên điện thoại thật gọi được backend qua Wi-Fi, không cần Internet trừ nền bản đồ.
