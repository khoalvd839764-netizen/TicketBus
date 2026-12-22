# FE00 · Dựng khung dự án

Thuộc: P07–P10, P13 · Quy tắc chung: [README](README.md)

- Làm: tạo Expo cho `mobile/passenger`, `mobile/pos` (`mobile/counter`, `mobile/staff` tạo ở FE10, FE11 theo cùng khung); Vite cho `web/admin`; lint, format, kiểm kiểu dùng chung; `.env.example`; thêm `node_modules`, bản build vào `.gitignore`.
- **Đề xuất, hỏi người dùng trước khi làm:** npm workspaces ở gốc repo và thư mục `packages/` (`tokens`, `api-client`, `ui-mobile`) cho phần app và web dùng chung, thay `web/shared` (nay chỉ còn một web). Đồng ý thì sửa cây thư mục trong [README](../../README.md).
- Xóa `.gitkeep` trước khi chạy công cụ tạo dự án.
- Repo chưa dùng git; nên khởi tạo trước gói này để lùi lại được.
- Xong khi: hai app mở được trên điện thoại Android, web mở được trên trình duyệt, cả ba dùng được phần chung; lệnh chạy ghi vào `context/INDEX.md`.
