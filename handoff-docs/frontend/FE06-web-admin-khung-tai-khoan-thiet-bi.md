# FE06 · Web Admin: khung, đăng nhập, tài khoản, thiết bị, phân ca

Thuộc: P10 · Cần trước: FE00, FE01 · Quy tắc chung: [README](README.md)

- Khung, đăng nhập & menu: AG1–AG11; component `Menu bên/*`, `Dải chỉ xem`, bảng, form, ô lọc. Menu theo 4 vai trò ([03-rbac](../../docs/03-rbac/README.md)); mục chưa làm ở mốc hiện tại thì ẩn. Quy tắc phiên: [08-security](../../docs/08-security/README.md).
- Tài khoản cấp quản lý (Admin): AA4, AA5, AA6, AA19; phiên đang mở: AA18.
- Nhân viên (IT đơn vị): AF3, AF4, AF5, AF10, AF11; phiên của đơn vị: AF9.
- Thiết bị (IT đơn vị): AF6, AF8, thêm danh sách máy chờ duyệt, chọn nhiều máy để duyệt, từ chối kèm lý do ([device-enrollment](../../docs/04-functions/device-enrollment.md), chi tiết ở [.temp/chinh-figma.md](../../.temp/chinh-figma.md) mục 5); duyệt khẩn cấp ở AE1.
- Quản lý đơn vị: AD4 (phần nhân viên), AD5, AD6 · AE1, AE8 · AD2 ở mức gán người vào ca để POS mở được ca (kiểm ràng buộc và sinh ca ở [FE10](FE10-web-admin-dieu-do-don-vi-van-tai.md)).
- Luật xác nhận Admin thứ hai, cho nghỉ việc, chuyển đơn vị: [03-rbac](../../docs/03-rbac/README.md) mục "Quy tắc".
- Dockerfile và dịch vụ `web` theo [docker](../../docs/09-deployment/docker.md); khi code vẫn chạy Vite ngoài Docker.
- Xong khi: đủ khung khớp Figma, đo tương phản WCAG AA cho Web Admin (`NFR15`); tạo Quản lý Trung tâm phải có Admin thứ hai xác nhận mới dùng được; cho nghỉ khi còn ca chưa đối soát thì nút bị khóa và hiện điều kiện còn vướng.
