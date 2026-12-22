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
| `web` | File tĩnh của Web Admin | | |
| `gateway` | nginx: `/api` tới `backend`, còn lại tới `web` (không chạy `web` thì trả 503 JSON); giới hạn số lần gọi API công khai | `backend` khỏe | `8080`, cho trình duyệt và điện thoại cùng Wi-Fi |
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
| `db/init/` | Tạo ba tài khoản database ([05-database](../05-database/README.md)); chỉ chạy khi volume còn trống |
| `scripts/tb.sh` | Lệnh gọn bên dưới |

Build hai image `backend` và `web` từ gốc repo, vì `web` cần `packages/`; có `.dockerignore` để bỏ `data/raw`, `demo`, `docs`, `node_modules`, `.env`.

## Lệnh
Đã chạy được: `init`, `dev`, `stop`, `status`, `logs`, `psql`, `backup`, `restore`, `reset`. Chưa có: `demo`, `test`.

| Lệnh | Việc |
|---|---|
| `bash scripts/tb.sh init` | Tạo `.env` nếu chưa có; không bao giờ ghi đè |
| `bash scripts/tb.sh dev` | Bật bản để code |
| `bash scripts/tb.sh demo` | Build và bật bản demo có dữ liệu, in ra địa chỉ IP để nhập vào app |
| `bash scripts/tb.sh stop` | Tắt, giữ nguyên dữ liệu |
| `bash scripts/tb.sh status` · `logs <dịch vụ>` | Xem tình trạng, xem log |
| `bash scripts/tb.sh psql [migrate, app, report]` | Mở database bằng một trong ba tài khoản |
| `bash scripts/tb.sh test` | Chạy test database rồi test backend, mỗi loại trên một `db_test` mới, rồi tắt |
| `bash scripts/tb.sh backup` · `restore <file>` | Sao lưu vào `backups/` (không commit), khôi phục; phải gõ `KHOIPHUC`. Hiện chỉ gồm database, ảnh thêm ở BE06 |
| `bash scripts/tb.sh reset` | **Xóa hết dữ liệu**, nạp lại từ đầu; phải gõ `XOA` để xác nhận, tự sao lưu trước |

## Điều dễ vướng
- Tài khoản database: `tb_migrate`, `tb_app`, `tb_report`. `postgres` chỉ để khởi tạo và sao lưu, không dùng trong code. Bảng mới không ai đọc được cho tới khi migration cấp quyền.
- `db` tự bật lại khi khởi động máy, trừ khi đã `stop`.
- Đổi mật khẩu database trong `.env` không có tác dụng khi volume đã có dữ liệu; phải đổi trong database hoặc `reset`.
- `depends_on` phải dùng điều kiện `service_healthy` và `service_completed_successfully`, nếu không backend chạy trước khi có bảng.
- Điện thoại không gọi được: kiểm tường lửa của máy cho cổng `8080`, và Wi-Fi có chặn các máy thấy nhau không; dự phòng bằng `adb reverse tcp:8080 tcp:8080`.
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
