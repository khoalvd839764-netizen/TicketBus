# FE02 · Hợp đồng API và dữ liệu giả lập

Thuộc: P01, P07–P10, P13 · Cần trước: FE00, TL01 · Quy tắc chung: [README](README.md)

- Làm: viết danh sách endpoint, request/response cho các màn vào [06-api](../../docs/06-api/README.md) **trước**, theo từng mốc: mốc 1 cho FE03–FE07, FE15; mốc 2, 3 viết trước khi bắt đầu FE08–FE11, FE13, FE14, FE16. Sau đó viết kiểu và bản giả lập trong `packages/api-client`. Tên trường theo [ERD](../../docs/diagrams/erd/erd.md).
- Bản giả lập có đủ ca lỗi: hết tiền, đang nợ, hết phiên, sai đơn vị, server chậm quá 700 ms.
- Tuyến và trạm lấy từ `data/processed/routes.json`.
- Xong khi: đổi biến môi trường là chuyển giữa giả lập và server thật, màn không phải sửa.
