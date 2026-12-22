# FE01 · Hợp đồng API và dữ liệu giả lập (Mốc 1)

Thuộc: P01, P07, P08, P10 · Cần trước: FE00, TL01 · Quy tắc chung: [README](README.md)

- Viết danh sách endpoint, request/response cho các màn mốc 1 (`FE02`, `FE03`, `FE04`, `FE06`, `FE07`) vào [06-api](../../docs/06-api/README.md) **trước**, tên trường theo [ERD](../../docs/diagrams/erd/erd.md) và [từ điển dữ liệu](../../docs/05-database/tu-dien-du-lieu.md). Hợp đồng mốc 2–3 bổ sung ở [FE08](FE08-api-moc-2-app-hanh-khach-mo-rong.md).
- Viết kiểu TypeScript và bản giả lập trong `packages/api-client`, đủ ca lỗi: hết tiền, đang nợ, hết phiên, sai đơn vị, server chậm quá 700 ms.
- Tuyến và trạm lấy từ `data/processed/seed_routes.json`.
- Xong khi: đổi biến môi trường là chuyển giữa giả lập và server thật mà màn không phải sửa; kiểm kiểu sạch.
