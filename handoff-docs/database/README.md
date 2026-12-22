# Database

- Nguồn chuẩn cột và quan hệ: [ERD](../../docs/diagrams/erd/erd.md); quy tắc: [05-database](../../docs/05-database/README.md). Khác ERD thì sửa ERD trước, rồi sinh lại [từ điển](../../docs/05-database/tu-dien-du-lieu.md).
- Tạo bảng và dữ liệu mẫu theo mốc: DB01 (mốc 1) rồi DB02 (mốc 2–3); tối ưu chỉ mục ở DB03. SQLite trên POS làm trong `FE04`.
- Số dư luôn tính từ `WalletTransactions`; `ScanLogs` và sổ cái chỉ thêm, không sửa, không xóa. Tiền là số nguyên (đồng).

Danh sách gói và thứ tự: [README gốc](../README.md#database).
