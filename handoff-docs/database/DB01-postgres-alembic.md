# DB01 · PostgreSQL và Alembic

Thuộc: P02 · Quy tắc chung: [README](README.md)

- Làm: dịch vụ PostgreSQL trong Docker Compose, khung Alembic ở `db/migrations`, tên biến kết nối trong `.env.example` (không ghi giá trị thật).
- Tạo ba tài khoản migration, backend, báo cáo ([05-database](../../docs/05-database/README.md)); Alembic chạy bằng tài khoản migration.
- Xong khi: máy sạch chạy một lệnh là có database, nâng và hạ migration được.
