# Chỉ mục

Đọc file này trước, sau đó chỉ mở những gì task cần.

| Khi cần | Đọc |
|---|---|
| **Đặc tả đã chốt (nguồn chuẩn)** | `docs/00-dac-ta-tong-quan.md` |
| Tìm code, xem hàm nào gọi hàm nào | CodeGraph, cách dùng ở `AGENTS.md` mục "Tìm và hiểu code" |
| Cấu trúc thư mục repo | `README.md` (mục Cây thư mục) |
| Hiểu dự án làm gì, thuật ngữ | `docs/01-overview/` |
| Công nghệ, kiến trúc, quyết định đã chốt | `docs/00-architecture/` |
| Online/offline, đồng bộ, ghi nhận khi offline | `docs/00-architecture/online-offline.md` |
| Yêu cầu chức năng và phi chức năng | `docs/02-requirements/` |
| Vai trò, quyền | `docs/03-rbac/` |
| Đơn vị vận tải: tham gia, hợp đồng, xe, tạm ngừng | `docs/04-functions/company-onboarding.md` |
| **Bản tóm tắt cho báo cáo** (bài toán, phạm vi, người dùng, luồng) | `docs/01-overview/` mục "File con" |
| Bản cho báo cáo: phân quyền · ngoại lệ, ràng buộc · dữ liệu · kiến trúc | `docs/03-rbac/duoc-lam-khong-duoc-lam.md` · `docs/02-requirements/ngoai-le-rang-buoc.md` · `docs/05-database/mo-hinh-cot-loi.md` · `docs/00-architecture/kien-truc-tech-stack.md` |
| Logo, icon, màu, hình dùng khi code | `docs/07-ui-ux/README.md` mục "Tài nguyên đã xuất từ Figma" |
| Chi tiết từng chức năng | `docs/04-functions/` |
| Tìm địa điểm, gợi ý tuyến; khách bấm xuống thì POS kêu (mốc 4) | `docs/04-functions/journey-planning.md`, `docs/04-functions/exit-confirm.md`, `docs/06-api/moc-4.md` |
| Khách báo xe đón, dẫn đường đi bộ theo phố (OSRM) | `docs/04-functions/pickup-request.md`, `docs/04-functions/journey-planning.md` |
| Nút SOS trên POS, cảnh báo trên Web Admin | `docs/04-functions/sos-incident.md` |
| Phản ánh dịch vụ của khách (thái độ, bỏ trạm, để quên đồ) | `docs/04-functions/service-feedback.md` |
| Bảng, quan hệ, từ điển dữ liệu, SQLite trên POS | `docs/05-database/`, ERD ở `docs/diagrams/erd/erd.md` |
| Endpoint, hợp đồng dữ liệu | `docs/06-api/` |
| **Ảnh và số đo từng khung Figma, xếp theo gói** | `docs/07-ui-ux/figma/README.md` |
| Màn hình, luồng người dùng, prototype Figma | `docs/07-ui-ux/` |
| Xác thực, dữ liệu nhạy cảm | `docs/08-security/` |
| Môi trường, deploy, vận hành; **kế hoạch Docker** | `docs/09-deployment/`, `docs/09-deployment/docker.md` |
| AWS, CI/CD: đã tạo gì, cách deploy, khôi phục | `docs/09-deployment/aws.md` |
| Sơ đồ UML, ERD, kiến trúc | `docs/diagrams/` (usecase, erd, sequence, architecture) |
| **Các cập nhật cuối cần làm trước khi viết SRS** | `context/lastupbeforesrs.md` |
| Danh sách test tay sau đợt sửa 2026-12-28 | `context/test-tay-2026-12-28.md` |
| Kế hoạch sửa tuyến, trạm trên bản đồ (chưa làm) | `context/plan-sua-tuyen-tren-ban-do.md` |
| Kế hoạch khách thấy vị trí xe buýt trên bản đồ, lấy từ POS (đã duyệt, chưa làm) | `context/plan-vi-tri-xe-cho-khach.md` |
| Nguồn báo chí, tham khảo | `docs/tham-khao.md` |
| **PDF tổng quan cho nhóm, PDF màn hình để báo cáo** và cách dựng lại | `docs/TicketBus-Tong-quan-nhom.pdf`, `docs/TicketBus-Man-hinh.pdf`; nội dung ở `docs/src/tong-quan-nhom/`, `docs/src/man-hinh-bao-cao/`; dựng bằng `python3 docs/src/build_tong_quan_nhom.py` (cần Chromium, `node_modules`) |
| Bản đề xuất PDF hiện hành và script build | `~/Downloads/TicketBus-De-xuat-2026-12-22.pdf` (đã chuyển ra ngoài repo), dựng lại vào `docs/` bằng `docs/src/build_de_xuat_2026_12_22.py` |
| Dữ liệu OSM thô, truy vấn Overpass, ETL | `data/raw/`, `data/processed/`, `data/etl/` |
| Demo bản đồ | `demo/index.html`, `demo/all-routes.html`, `demo/metro.html` |
| **Kế hoạch, thứ tự làm, gói frontend / backend / database / test / tài liệu** | `handoff-docs/README.md` |
| **Nhận việc, thứ tự làm, đợt nào tiếp theo** | `context/handoffs/2026-12-22-timeline-cong-viec.md` |
| Yêu cầu (FR, NFR) nào do gói nào làm, kiểm ở đâu | `handoff-docs/do-phu.md` |
| Việc đang làm, ai làm tới đâu | `context/PACKAGES.md`, `context/handoffs/README.md` |
| Đề xuất bổ sung App Nhân viên (chưa chốt) | `context/plan-app-nhan-vien.md` |
| Đề xuất nâng cấp theo tác nhân, gồm IT đơn vị | `context/plan-nang-cap-tac-nhan.md` |
| Kế hoạch nâng cấp Web Admin cho vai trò Admin: Chờ duyệt, Tổng quan, Báo cáo (đã làm, chờ review) | `context/plan-tong-quan-admin.md` |
| Phân tích QA 300 TC & kế hoạch BigUpdate (86 bug, 6 đợt) | `context/plan-bigupdate-qa-300tc.md` |
| Kỹ năng theo lĩnh vực | `skills/README.md` |

Quan hệ giữa đặc tả và `docs/0x-*`: đặc tả là bản tóm tắt đã chốt; các mục số chứa chi tiết và link về đặc tả, không chép lại. Đổi quyết định đã chốt thì sửa đặc tả trước.

## Lệnh của dự án

| Việc | Lệnh |
|---|---|
| Nhập MapTiler key vào `config.js` | `bash setup.sh` |
| Tạo `.env`, bật dev / demo | `bash scripts/tb.sh init`, `bash scripts/tb.sh dev`, `bash scripts/tb.sh demo` |
| Sao lưu / khôi phục (gồm cả ảnh) | `bash scripts/tb.sh backup`, `bash scripts/tb.sh restore backups/<file>.dump` |
| Xem mã OTP ở bản demo | `bash scripts/tb.sh otp` |
| Tải địa điểm Overture (cần `duckdb`), rồi nạp vào database | `python3 data/etl/fetch_overture_places.py`, `bash scripts/tb.sh load-places` |
| Dựng, nạp mọi tuyến OSM ngoài 5 tuyến mẫu | `python3 data/etl/build_more_routes.py`, `bash scripts/tb.sh load-routes` |
| Làm mới dữ liệu đi bộ OpenStreetMap cho dịch vụ `osrm` | `bash data/etl/fetch_walk_osm.sh` |
| Dựng lại đường tuyến từ OSM | `python3 data/etl/build_route_shapes.py` |
| Build 4 APK cho nút tải ở màn đăng nhập Web Admin | `bash scripts/apk.sh build <địa chỉ máy chủ>` |
| Kiểm cấu hình nginx, Caddy, Compose, script | `bash scripts/check-config.sh` |
| Build APK cài độc lập qua LAN | Xem mục "Build APK cài độc lập" ở `docs/09-deployment/docker.md` |
| Xem mọi lệnh Docker của dự án | `bash scripts/tb.sh help` |
| Mở lại App Hành khách khi đã cài | `cd mobile/passenger && npx expo start`, bấm `a` |
| Chạy demo bản đồ | `python3 -m http.server 8000` rồi mở `http://localhost:8000/demo/` |
| Build lại `demo/all-routes.html` từ OSM | `python3 data/etl/build_demo.py` |
| Sinh lại dữ liệu 5 tuyến demo để nạp database | `python3 data/etl/build_seed_routes.py` |
| Build lại `demo/metro.html` | `python3 data/etl/build_metro.py` |
| Vẽ lại sơ đồ Use Case (cần `rsvg-convert`) | `python3 docs/src/build_usecase.py` |
| Sinh lại từ điển dữ liệu sau khi sửa ERD | `python3 docs/src/build_tu_dien.py` |
| Build PDF đề xuất (cần Chrome hoặc Chromium) | `python3 docs/src/build_de_xuat_2026_12_22.py` |
| Backend, mobile, web admin, test | Xem bảng lệnh Đợt 1 ngay dưới |
| Chạy test backend trên `db_test` | `bash scripts/tb.sh test` |
| Cài đặt & kiểm kiểu/lint frontend | `npm install --legacy-peer-deps`, `npm run typecheck`, `npm run lint` |
| Chạy Web Admin (dev / build) | `npm run web:dev` (mở `http://localhost:5173`), `npm run web:build` |
| Chạy app mobile (Android emulator) | `cd mobile/passenger && npx expo run:android` (tương tự `mobile/pos`), đặt `ANDROID_HOME=~/Android/Sdk` |
