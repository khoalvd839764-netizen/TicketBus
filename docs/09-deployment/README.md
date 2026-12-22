# Deployment

Trạng thái: mô hình đã chốt; file cấu hình chưa có.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 6, 9](../00-dac-ta-tong-quan.md).

## Đã chốt
- Docker Compose chạy: backend, PostgreSQL, Web Admin, nginx gateway.
- Bốn app Android build thành APK, gọi API qua gateway.
- Chỉ có môi trường local/demo; không có production.
- Backend chạy một tiến trình; ảnh giấy tờ ở một volume riêng.
- Bản demo cần các máy chung một mạng, không cần Internet trừ nền bản đồ. Điện thoại gọi laptop bằng IP trong mạng (hoặc `adb reverse` qua cáp); app phải cho phép `http` không mã hóa ở bản demo.

## Hiện tại
- Demo bản đồ tĩnh: `python3 -m http.server 8000` (cấu hình `demo` trong `.claude/launch.json`), mở `http://localhost:8000/demo/`.

## Cần làm
- Dựng Docker theo [docker.md](docker.md).
- TODO: cách build APK (EAS hay build local) và cấu hình địa chỉ gateway cho máy thật trong mạng LAN.

## File con

- [docker.md](docker.md): các dịch vụ, cổng, lệnh chạy, sao lưu, chia việc theo gói.
