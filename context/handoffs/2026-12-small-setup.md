## Dựng khung skills/ docs/ context/
- Ngày: 2026-12-16
- Gói: P01
- Công cụ / phiên thực hiện: Claude Code
- Trạng thái: xong

### Đã làm
- Tạo `docs/00-architecture` … `docs/09-deployment`, `context/`, `skills/`, `AGENTS.md`, `CLAUDE.md`.
- Chuyển skill `ticketbus-context` từ `.claude/skills/` sang `skills/`; `.claude/skills` là liên kết tới `../skills`.
- Điền README các mục docs: link về `docs/00-dac-ta-tong-quan.md`, phần chưa biết để TODO.
- Ghi 11 gói P01–P11 vào `context/PACKAGES.md`.

### File đã đổi
`docs/README.md`, `skills/ticketbus-context/SKILL.md` (thêm dòng đọc `context/INDEX.md`); còn lại là file mới.

### Đã kiểm tra bằng cách nào, kết quả
Chỉ là tài liệu, không có test để chạy.

### Quyết định và lý do
- Đặc tả tổng quan vẫn là nguồn chuẩn; mục số chỉ chứa chi tiết và link về đặc tả, không chép lại, để tránh hai nơi lệch nhau.

### Còn lại, rủi ro, bước tiếp theo
- Các TODO trong từng `docs/0x-*/README.md`. Ưu tiên ERD và 4 chức năng lõi (P01).

## Dọn file trùng ở thư mục gốc
- Ngày: 2026-12-16
- Gói: (chung)
- Công cụ / phiên thực hiện: Claude Code
- Trạng thái: xong

### Đã làm
Chuyển vào thùng rác của hệ thống (khôi phục được): `routes.json`, `q.txt` (trùng bản trong `data/`), `t.json` (giống hệt `data/hcm_bus_raw.json`), `hcm_bus_raw.json` và `hcm2.json` ở gốc (trang lỗi Overpass, 634 byte).

### Đã kiểm tra bằng cách nào, kết quả
- `cmp` xác nhận các file trùng; grep cho thấy không script hay HTML nào tham chiếu bản ở gốc (`index.html` nhúng sẵn dữ liệu, ETL đọc `data/`).
- Sau khi dọn: chạy `python3 -m http.server 8000`, mở `index.html` và `demo/all-routes.html` – cả hai tải được, không có lỗi console. Chưa chạy lại hai script ETL.

### Còn lại, rủi ro, bước tiếp theo
Không.

## Sắp lại cây thư mục theo kiến trúc
- Ngày: 2026-12-16 · Gói: P01, P02 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Cây mới ghi ở đặc tả mục 9 (bỏ chữ "tạm thời"). Đã tạo khung rỗng (`.gitkeep`) cho backend, mobile, web, nfc-bridge, gateway, db.
- Dời `index.html` → `demo/`, dữ liệu OSM thô → `data/raw/`, `routes.json` → `data/processed/`; xóa `docs/api/` rỗng.

### Quyết định và lý do
- Người dùng chốt mỗi module backend đủ 4 tầng (đặc tả mục 9 cũ đặt tầng ở cấp toàn backend, trái mục 6 Modular Monolith).
- Người dùng chọn tạo sẵn khung rỗng thay vì đợi công cụ scaffold.

### Kiểm tra
- Chạy lại 2 script ETL: `demo/all-routes.html`, `demo/metro.html` giống hệt bản cũ (`cmp`). Mở 3 trang demo: nạp được `config.js` và tile bản đồ, không có lỗi console.

### Còn lại, rủi ro, câu hỏi mở
- Khi scaffold Expo/Vite vào `mobile/*`, `web/*`: công cụ có thể từ chối thư mục không rỗng, xóa `.gitkeep` trước.
- `http://localhost:8000/` giờ là danh sách thư mục; demo ở `/demo/`.

## README: cây thư mục chi tiết
- Ngày: 2026-12-16 · Gói: P01 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- `README.md` giờ là nguồn chuẩn của cây thư mục (trạng thái ✅/⬜, gói Pxx, quy tắc phụ thuộc backend). Đặc tả mục 9 chỉ còn link và điều đã chốt.

### Còn lại, rủi ro, câu hỏi mở
- Thêm/dời thư mục thì sửa README, đổi ⬜ → ✅ khi có code.
- Chưa xử lý (người dùng chưa trả lời): thêm `packages/` dùng chung cho 2 app mobile (định dạng QR/vé offline), chuyển migration vào `backend/migrations/` nếu dùng Alembic.
