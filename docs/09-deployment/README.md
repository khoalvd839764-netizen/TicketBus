# Deployment

Trạng thái: đã có Docker Compose, `scripts/tb.sh` (`init`, `dev`, `demo`, `backup`, `restore`), quy trình build APK cài độc lập qua LAN ([docker.md](docker.md)).

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 6, 9](../00-dac-ta-tong-quan.md).

## Đã chốt
- Docker Compose chạy: backend, PostgreSQL, Web Admin, nginx gateway, OSRM.
- Bốn app Android build thành APK, gọi API qua gateway.
- Chỉ có môi trường local/demo; không có production. Bản trên AWS cũng là `APP_ENV=demo`, chỉ dùng dữ liệu giả ([aws.md](aws.md)).
- Backend chạy một tiến trình; ảnh giấy tờ ở một volume riêng.
- Bản demo cần các máy chung một mạng, không cần Internet trừ nền bản đồ. Điện thoại gọi laptop bằng IP trong mạng (hoặc `adb reverse` qua cáp); app phải cho phép `http` không mã hóa ở bản demo.

## Hiện tại
- Demo bản đồ tĩnh: `python3 -m http.server 8000` (cấu hình `demo` trong `.claude/launch.json`), mở `http://localhost:8000/demo/`.

## Cần làm
- Đã hoàn tất Docker Compose, sao lưu/khôi phục kèm ảnh, sửa DNS gateway hết 502 và hướng dẫn build APK cài độc lập (local release APK, không cần Metro, trỏ địa chỉ gateway LAN) ở [docker.md](docker.md).
- Mốc 2–3 chỉ thêm APK mới vào cùng quy trình build ở [docker.md](docker.md).

## File con

- [aws.md](aws.md): máy chủ AWS, CI/CD, deploy, sao lưu.
- [docker.md](docker.md): các dịch vụ, cổng, lệnh chạy, sao lưu, chia việc theo gói.
