## Trang Web Dev tổng hợp OTP (`/dev-otp`)
- Ngày: 2026-12-25 · Gói: P02, P03 · Công cụ: Antigravity · Trạng thái: xong

### Kết quả
- Thêm hộp thư OTP in-memory (`deque(maxlen=200)` + `threading.Lock`) tại `backend/app/core/dev_otp_inbox.py`, không lưu plaintext OTP vào PostgreSQL; gắn hook tại `IdentityService._create_otp`, `IdentityService._verify_otp`, `CounterService.verify_otp` và `CounterService._consume_otp`.
- Thêm router `backend/app/modules/identity/api/dev_otp_router.py` (`GET /api/v1/dev/otps`, `DELETE /api/v1/dev/otps`, `GET /dev-otp`) có `@public_endpoint`, cấu hình `DEV_OTP_TOKEN` (`.env.example`, `docker-compose.yml`), và proxy `location = /dev-otp` trong `gateway/nginx.conf`.
- Chỉ bật khi `settings.mock_services` là `True` (`dev`/`demo`), môi trường khác trả `404`; giữ nguyên `dev_otp`, log `OTP demo` và `bash scripts/tb.sh otp`. Chi tiết vận hành: [docker.md](../../docs/09-deployment/docker.md).

### Quyết định và lý do
- `GET /dev-otp` vẫn trả trang HTML rỗng (không chứa OTP) để người dùng nhập token trên giao diện (`sessionStorage`); API `/api/v1/dev/otps` mới kiểm `401` (thiếu) / `403` (sai) bằng `hmac.compare_digest`.
- Đóng mặc định: `demo` chưa cấu hình `DEV_OTP_TOKEN` thì API trả `403 DEV_OTP_TOKEN_NOT_CONFIGURED`, vì ai đọc được OTP là chiếm được tài khoản hành khách; chỉ `dev` được để trống.
- Không nhận token qua query (sẽ lọt vào access log); link chia sẻ dùng `#token=...`.
- Trang `/dev-otp` không dùng CDN ngoài và có fallback `execCommand("copy")` để hoạt động tốt qua `http://<LAN_IP>:8080/dev-otp` (không cần HTTPS/Internet).
- Hook `mark_otp_used` đặt ở cả `CounterService.verify_otp` (nơi cập nhật `used_at` trong DB) và `CounterService._consume_otp` để trạng thái `Đã dùng` khớp ngay khi xác thực tại quầy; hàm là idempotent.

### Kiểm tra
- `bash scripts/tb.sh test` pass (DB 13/13, BE 488/488 gồm 5 test mới trong `backend/tests/test_dev_otp_inbox.py`); `nginx -t` cho `gateway/nginx.conf` pass.
- Chưa mở thử trực tiếp trên trình duyệt / cụm Docker AWS thực tế (cần rebuild `backend` và reload/restart `gateway` khi deploy).

## Review trang OTP, Docker; viết CI, CD cho AWS; nút tải APK
- Ngày: 2026-12-26 · Gói: P02, P03, P10 · Công cụ: Claude Code · Trạng thái: đã gộp vào `main`, đã deploy lần đầu

### Cần biết
- `.env` cũ chưa có `DEV_OTP_TOKEN`: chạy `bash scripts/tb.sh init` rồi bật lại demo, nếu không trang OTP bị khóa.
- Mã bị nhập sai quá số lần hiện "Đã khóa"; API trả thêm `locked`.
- `tb.sh dev`, `demo` luôn tạo lại `gateway`, vì `docker compose up` không nạp lại `nginx.conf` khi chỉ file đó đổi.
- Healthcheck của `backend` đọc trường `db`: `/api/v1/health` vẫn trả 200 khi database lỗi.
- Test backend phụ thuộc thứ tự file: chia nhóm tùy ý thì `seed_m1.py` hỏng.
- AWS, các bước còn lại, điều chưa thử: [aws.md](../../docs/09-deployment/aws.md).
- Nút "Tải app Android" ở màn đăng nhập là tạm thời (`AppDownloads.tsx`), đọc `downloads/apps.json` do `scripts/apk.sh` tạo. Đã build 4 APK trỏ `https://ticketbus.khoadang.site` vào `downloads/` (không commit).
- Đổi địa chỉ máy chủ rồi build lại thì Gradle và Metro dễ đóng gói mã JS cũ mà vẫn báo thành công; `apk.sh` đã xóa bản cũ và kiểm địa chỉ trong APK.

### Kiểm tra
- DB 13/13, BE 492/492; typecheck, lint, build web, test 6 workspace JS đạt.
- Chạy demo thật qua gateway và trình duyệt: thiếu token 403, token qua query 401, 40 lần sai token thì 28 lần bị 429, "Đã khóa" hiện đúng.
- Bộ Compose cho AWS chạy đủ trên máy local (HTTPS, tải file, IP khách, sao lưu).
- AWS đã nạp đủ tuyến, địa điểm, lịch chạy như local (aws.md mục Nạp đủ dữ liệu); tìm địa điểm và gợi ý tuyến chạy đúng.
- Deploy thật lên AWS đạt: web, API, sao lưu S3, 4 APK trên máy chủ khớp mã băm.
- Chưa chạy: nhánh tự quay về bản cũ, khôi phục từ S3, 4 APK mới trên điện thoại thật.
