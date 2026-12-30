# FE00 · Khung dự án, token/component và thử nghiệm Keystore

Thuộc: P07–P10, P13 · Quy tắc chung: [README](README.md)

- Khung dự án: tạo Expo cho `mobile/passenger`, `mobile/pos` (`mobile/counter`, `mobile/staff` tạo ở FE11, FE12 theo cùng khung); Vite cho `web/admin`; lint, format, kiểm kiểu dùng chung; `.env.example`; cập nhật `.gitignore` cho `node_modules`, bản build. Xóa `.gitkeep` trước khi chạy công cụ tạo dự án.
- `packages/` dùng chung bằng npm workspaces: `tokens`, `api-client`, `ui-mobile` ([đặc tả mục 9](../../docs/00-dac-ta-tong-quan.md)); xóa `web/shared` rỗng. Thử sớm việc Expo và Vite cùng đọc `tokens`; cấu hình mất quá một ngày thì chỉ giữ chung `tokens`, `api-client`, còn component để trong từng app và báo người dùng.
- Token & component app (nguồn: Figma `02 · Foundations` `1:2`, `03 · Components` `1:3`): `packages/tokens` (12 biến màu `TicketBus`, cỡ chữ, bo góc, khoảng cách dùng chung app và web); font Be Vietnam Pro, Saira SemiCondensed (số), Barlow Bold (tên thương hiệu), kiểm dấu tiếng Việt không cắt; `packages/ui-mobile` (Nút 7 biến thể, Ô nhập, Nhãn trạng thái, Bảng số tuyến, Cảnh báo, Thanh dưới, Icon, Thẻ phiên làm việc, mặt kính tự dựng).
- **Thử nghiệm rủi ro sớm (spike Keystore):** tạo development build tối thiểu thử sinh khóa ECDSA P-256 và ký trong Android Keystore trên điện thoại thật ngay ở gói này. Nếu thư viện Expo/RN không ký được trong Keystore thì chốt phương án native module trước khi code tiếp.
- Xong khi: hai app mở được trên Android, web mở được trên trình duyệt, cả ba dùng chung `packages/tokens`; có màn xem thử đủ component mobile; đo tương phản WCAG AA (`NFR-UX-02`) ghi vào `docs/07-ui-ux`; có kết quả thử ký Keystore trên máy thật; lệnh chạy ghi vào `context/INDEX.md`.
