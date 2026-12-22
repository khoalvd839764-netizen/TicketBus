# BE09 · Đối soát ca và báo cáo

Thuộc: P05, P10 · Cần trước: BE08 · Quy tắc chung: [README](README.md)

- Làm: nhập tiền thực nhận, báo lệch, xử lý lệch; báo cáo doanh thu, sản lượt, nợ, tiền mặt theo tuyến và đơn vị ([shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)).
- Báo cáo tỷ lệ lượt offline theo tuyến và điểm sóng yếu từ GPS của lượt quét (màn ở [FE14](../frontend/FE14-web-admin-dieu-do-ho-tro.md)).
- Báo cáo thuộc module `reporting`: truy vấn SQL trực tiếp, lọc theo đơn vị, không lưu bảng tổng hợp; xuất Excel.
- Mọi truy vấn báo cáo, kể cả xuất Excel, đi qua hàm chung có phạm vi và dùng tài khoản database chỉ đọc ([00-architecture](../../docs/00-architecture/README.md)).
- Xong khi: API không trả số phải nộp trước khi nhập số đếm được; tổng báo cáo khớp sổ cái.
