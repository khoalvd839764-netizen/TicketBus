# Backend

- FastAPI, 6 module, mỗi module 4 tầng; bảng của từng module, chiều được gọi và cách lọc theo đơn vị: [00-architecture](../../docs/00-architecture/README.md).
- Quy ước API, mã lỗi, phân trang: [06-api](../../docs/06-api/README.md). Endpoint theo hợp đồng viết ở [FE01](../frontend/FE01-hop-dong-api-moc-1.md) (mốc 1) và [FE08](../frontend/FE08-api-moc-2-app-hanh-khach-mo-rong.md) (mốc 2–3); cần đổi thì sửa hợp đồng trước, báo gói frontend liên quan.
- Mọi endpoint kiểm vai trò và đơn vị ở server ([03-rbac](../../docs/03-rbac/README.md)).
- **Một gói xong khi:** endpoint chạy đúng hợp đồng, có unit test, frontend chuyển từ giả lập sang server thật mà không sửa màn.

Danh sách gói và thứ tự: [README gốc](../README.md#backend).
