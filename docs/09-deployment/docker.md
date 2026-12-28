# Kế hoạch Docker

Trạng thái: các dịch vụ dưới đây đã có (2026-12-22); còn lại xem mục "Chia theo gói". Mô hình triển khai: [README](README.md). Làm dần theo gói, xem mục "Chia theo gói".

## Cái gì chạy trong Docker
| Trong Docker | Ngoài Docker |
|---|---|
| PostgreSQL, backend, Web Admin (bản build), nginx gateway | 4 app Android (cài APK hoặc chạy bằng Expo) |
| Migration, dữ liệu mẫu, database cho test | Web Admin khi đang code (Vite chạy thẳng trên máy, tải lại nhanh hơn) |

## Các dịch vụ
| Dịch vụ | Việc | Chờ | Mở cổng ra ngoài |
|---|---|---|---|
| `db` | PostgreSQL 17, dữ liệu ở volume `db_data` | | Chỉ khi dev, và chỉ `127.0.0.1:5432` |
| `migrate` | Chạy Alembic bằng tài khoản migration rồi thoát | `db` khỏe | |
| `seed` | Nạp dữ liệu mẫu rồi thoát; chạy lại không tạo trùng, ngày ca luôn là hôm nay | `migrate` xong | |
| `backend` | FastAPI, **đúng một tiến trình** vì có bộ hẹn giờ; ảnh giấy tờ ở volume `uploads` | `migrate` xong | |
| `osrm` | Tính đường đi bộ (OSRM), dữ liệu nằm sẵn trong image; hỏng thì app khách chỉ hướng thẳng. Đo 2026-12-26: khoảng 14 MB RAM riêng cộng bộ nhớ đệm file, p95 3 ms | | |
| `web` | File tĩnh của Web Admin | | |
| `gateway` | nginx: `/api` tới `backend`, còn lại tới `web` (không chạy `web` thì trả 503 JSON); giới hạn số lần gọi API công khai; `/tiles/` lấy hộ và lưu đệm ảnh nền OpenStreetMap cho App Hành khách | `backend` khỏe | `8080`, cho trình duyệt và điện thoại cùng Wi-Fi |
| `db_test` | PostgreSQL lưu trong RAM, dùng cho test, tắt là mất | | `127.0.0.1:5433`, chỉ bật khi test |

- Chỉ `gateway` nhận kết nối từ mạng ngoài. `db` và `backend` nằm trong mạng nội bộ của Docker.
- Mọi dịch vụ chạy lâu có kiểm tra sức khỏe, tự chạy lại khi lỗi, và giới hạn dung lượng log để không đầy ổ đĩa.
- Phiên bản image ghi cụ thể, không dùng `latest`. Container của backend không chạy bằng quyền root.

## File
| File | Dùng để |
|---|---|
| `docker-compose.yml` | Bản chuẩn, dùng cho demo |
| `docker-compose.dev.yml` | Chồng lên khi code: mở cổng `db`; sau này thêm backend tự nạp lại khi sửa, không chạy `web` |
| `.env.example` | Chỉ tên biến, có commit |
| `.env` | Giá trị thật, không commit; `tb.sh init` sinh mật khẩu và khóa ngẫu nhiên |
| `backend/Dockerfile`, `web/admin/Dockerfile`, `gateway/nginx.conf` | Từng dịch vụ |
| `routing/Dockerfile` | Dựng `osrm` từ `data/processed/walk_hcm.osm.pbf`; làm mới dữ liệu: `bash data/etl/fetch_walk_osm.sh` |
| `db/init/` | Tạo ba tài khoản database ([05-database](../05-database/README.md)); chỉ chạy khi volume còn trống |
| `scripts/tb.sh` | Lệnh gọn bên dưới |

Build hai image `backend` và `web` từ gốc repo, vì `web` cần `packages/`; có `.dockerignore` để bỏ `data/raw`, `demo`, `docs`, `node_modules`, `.env`.

## Lệnh
Đã chạy được: `init`, `dev`, `demo`, `stop`, `status`, `logs`, `psql`, `test`, `backup`, `restore`, `reset`.

| Lệnh | Việc |
|---|---|
| `bash scripts/tb.sh init` | Tạo `.env` nếu chưa có; không bao giờ ghi đè |
| `bash scripts/tb.sh dev` | Bật bản để code |
| `bash scripts/tb.sh demo` | Build và bật bản demo có dữ liệu (`APP_ENV=demo`, không trả `dev_otp`), in ra địa chỉ IP LAN để nhập vào app |
| `bash scripts/tb.sh otp` | Xem 5 mã OTP mới nhất của bản demo (hoặc mở `http://<host>:8080/dev-otp` khi `APP_ENV` là `dev`/`demo`) |
| `bash scripts/tb.sh stop` | Tắt, giữ nguyên dữ liệu |
| `bash scripts/tb.sh status` · `logs <dịch vụ>` | Xem tình trạng, xem log |
| `bash scripts/tb.sh psql [migrate, app, report]` | Mở database bằng một trong ba tài khoản |
| `bash scripts/tb.sh test [db, backend]` | Chạy test database rồi test backend (hoặc một trong hai), mỗi loại trên một `db_test` mới, rồi tắt |
| `bash scripts/tb.sh backup` · `restore <file>` | Sao lưu database và ảnh (`uploads`) vào `backups/` (không commit), khôi phục; phải gõ `KHOIPHUC` |
| `bash scripts/tb.sh load-demo` | Tự sao lưu rồi nạp dữ liệu mẫu vận hành 30 ngày gần nhất (`db/seed/seed_demo_30days.py`, gồm cả ca hôm nay + 3 ngày tới và ảnh nhỏ minh họa trong `uploads`); chỉ chạy khi `APP_ENV` là `dev`/`demo`, từ chối khi `TB_AWS=1`, dùng `SEED_STAFF_PASSWORD` trong `.env` (không in ra màn hình), chạy lại không tạo trùng |
| `bash scripts/tb.sh reset-admin-phone <username> <số mới>` | Khi Admin duy nhất mất điện thoại: đổi số nhận OTP, đăng xuất mọi phiên, quên mọi trình duyệt đã nhớ; hỏi lại trước khi làm, chỉ áp dụng cho tài khoản Admin |
| `bash scripts/tb.sh reset` | **Xóa hết dữ liệu**, nạp lại từ đầu; phải gõ `XOA` để xác nhận, tự sao lưu trước |

## Build APK cài độc lập (không cần Metro)
Thay `<LAN_IP>` bằng địa chỉ máy chủ in ra từ `bash scripts/tb.sh demo`:
```bash
# App Hành khách
cd mobile/passenger && EXPO_PUBLIC_API_MODE=real EXPO_PUBLIC_API_BASE_URL=http://<LAN_IP>:8080 npx expo prebuild --platform android && cd android && ./gradlew assembleRelease
# App Soát vé (POS) — bản release tự ẩn DevTools (__DEV__ = false)
cd mobile/pos && EXPO_PUBLIC_API_MODE=real EXPO_PUBLIC_API_BASE_URL=http://<LAN_IP>:8080 npx expo prebuild --platform android && cd android && ./gradlew assembleRelease
```
Làm cả 4 app và đưa vào nút "Tải app Android" ở màn đăng nhập Web Admin: `bash scripts/apk.sh build http://<LAN_IP>:8080` (file nằm ở `downloads/`, không commit).

File APK xuất ra tại `android/app/build/outputs/apk/release/app-release.apk`. Cài bằng `adb install -r <file.apk>`.

**Force Update:** server từ chối đăng nhập từ bản app thấp hơn bản tối thiểu (header `X-App-Version`, không có thì coi là bản cũ; `426 APP_UPDATE_REQUIRED`); App Hành khách, Nhân viên bản không gửi header (`0.1.0`) bị đăng xuất luôn (`401`), trừ gửi xác nhận xuống xe. POS và Quầy bản cũ vẫn kết ca, gửi nốt lượt. Phát hành bản mới thì tăng `version` trong `app.json` của app có thay đổi; bản tối thiểu tính riêng từng app nên app không đổi thì không phải cập nhật. `GET /api/v1/app-version` đọc `downloads/apps.json` (backend gắn `DOWNLOADS_DIR` chỉ đọc). Chưa có APK tải được thì không khóa ai. Mặc định bản tối thiểu là bản đang phát hành; đổi bằng `APP_MIN_VERSION` (riêng từng app: `APP_MIN_VERSION_POS`… nếu truyền vào container) và `APP_FORCE_UPDATE` trong `.env`.

- Bản debug dựng từ máy ảo thiếu thư viện cho chip máy thật, mở lên là văng. Dựng đủ cả hai: `./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a,x86_64`.
- Android chặn `http://` ở bản release; `mobile/plugins/with-lan-http.js` chỉ mở khi `EXPO_PUBLIC_API_BASE_URL` là `http://`, nên phải đặt biến này ở **cả** bước `prebuild`. Đổi địa chỉ máy chủ thì build lại APK.

## Chạy thử "máy sạch" (không đụng dữ liệu đang có)
```bash
COMPOSE_PROJECT_NAME=tb_clean GATEWAY_PORT=8082 bash scripts/tb.sh demo
```

## Điều dễ vướng
- `/tiles/` dùng máy chủ ảnh miễn phí của OpenStreetMap, phải theo [quy định của họ](https://operations.osmfoundation.org/policies/tiles/): nêu tên ứng dụng, lưu đệm, không tải hàng loạt. Không dùng CARTO vì nay bắt đăng ký khóa (kiểm 2026-12-26). Đổi nguồn thì sửa ở `gateway/nginx.conf`, không phải phát hành lại app.
- Tài khoản database: `tb_migrate`, `tb_app`, `tb_report`. `postgres` chỉ để khởi tạo và sao lưu, không dùng trong code. Bảng mới không ai đọc được cho tới khi migration cấp quyền.
- `db` tự bật lại khi khởi động máy, trừ khi đã `stop`.
- Đổi mật khẩu database trong `.env` không có tác dụng khi volume đã có dữ liệu; phải đổi trong database hoặc `reset`.
- `depends_on` phải dùng điều kiện `service_healthy` và `service_completed_successfully`, nếu không backend chạy trước khi có bảng.
- Điện thoại không gọi được: kiểm tường lửa của máy cho cổng `8080`, và Wi-Fi có chặn các máy thấy nhau không; dự phòng bằng `adb reverse tcp:8080 tcp:8080`.
- Bản demo dùng cookie `Secure`: mở Web Admin ngay trên máy chủ (`http://127.0.0.1:<cổng>`). Mở từ máy khác bằng `http://<IP>` thì tải lại trang là phải đăng nhập lại.
- Trang `/dev-otp` (và API `/api/v1/dev/otps`) chỉ bật khi `APP_ENV` là `dev`/`demo`, giữ tối đa 200 mã gần nhất trong RAM (không lưu plaintext vào PostgreSQL). Bản `demo` bắt buộc có `DEV_OTP_TOKEN` trong `.env` (thiếu thì API trả `403`), chỉ `dev` được để trống. API nhận token qua header `X-Dev-Otp-Token`; link chia sẻ trang dùng `/dev-otp#token=...` (phần sau `#` không gửi lên server). Ở môi trường khác (`prod`/`staging`) mọi route này trả `404`.
- Bản demo không cần Internet: build image và tải sẵn trước ngày trình bày.

## Chia theo gói
| Gói | Phần Docker |
|---|---|
| [DB01](../../handoff-docs/database/DB01-postgres-bang-du-lieu-moc-1.md) | `db`, `db/init/`, `db_test`, `.env.example`, `tb.sh`, `migrate`, `seed` |
| [BE00](../../handoff-docs/backend/BE00-khung-dang-nhap-tai-khoan.md) | `backend`, `gateway`, `docker-compose.dev.yml`, `tb.sh test` |
| [FE06](../../handoff-docs/frontend/FE06-web-admin-khung-tai-khoan-thiet-bi.md) | `web` |
| [BE06](../../handoff-docs/backend/BE06-dong-goi-demo.md) | `tb.sh demo`; `backup`, `restore` gồm cả ảnh; chạy thử trên máy sạch và khi không có Internet |

## Không dùng
- Kubernetes, Docker Swarm: chỉ có một máy demo.
- Chạy app Android trong Docker: không cắm được điện thoại và camera một cách ổn định.
- Gộp `web` vào `gateway`: bớt một container nhưng mỗi lần sửa web phải build lại gateway.
