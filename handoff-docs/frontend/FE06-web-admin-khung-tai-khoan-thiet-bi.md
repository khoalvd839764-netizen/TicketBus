# FE06 · Web Admin: khung, đăng nhập, tài khoản, thiết bị, phân ca

Thuộc: P10 · Cần trước: FE00, FE01 · Quy tắc chung: [README](README.md)

- **Đối chiếu:** ảnh và số đo từng khung ở [figma](../../docs/07-ui-ux/figma/README.md), nhóm FE06 (32 khung).
- Khung, đăng nhập & menu: AG1–AG11; component `Menu bên/*`, `Dải chỉ xem`, bảng, form, ô lọc. Menu theo 4 vai trò ([03-rbac](../../docs/03-rbac/README.md)); mục chưa làm ở mốc hiện tại thì ẩn. Quy tắc phiên: [08-security](../../docs/08-security/README.md).
- Tài khoản cấp quản lý (Admin): AA4, AA5, AA6, AA19; phiên đang mở: AA18.
- Nhân viên (IT đơn vị): AF3, AF4, AF5, AF10, AF11; phiên của đơn vị: AF9.
- Thiết bị (IT đơn vị): AF6, AF8 (duyệt một máy), AF12 (duyệt nhiều máy) ([device-enrollment](../../docs/04-functions/device-enrollment.md)); Quản lý đơn vị duyệt khẩn cấp: AE1 → AE17.
- Quản lý đơn vị: AD4 (phần nhân viên), AD5, AD6 · AE1, AE8 · AD2 ở mức gán người vào ca để POS mở được ca (kiểm ràng buộc và sinh ca ở [FE10](FE10-web-admin-dieu-do-don-vi-van-tai.md)).
- Luật xác nhận Admin thứ hai, cho nghỉ việc, chuyển đơn vị: [03-rbac](../../docs/03-rbac/README.md) mục "Quy tắc".
- Dockerfile và dịch vụ `web` theo [docker](../../docs/09-deployment/docker.md); khi code vẫn chạy Vite ngoài Docker.
- Xong khi: đủ khung khớp Figma, đo tương phản WCAG AA cho Web Admin (`NFR-UX-02`); tạo Quản lý Trung tâm phải có Admin thứ hai xác nhận mới dùng được; cho nghỉ khi còn ca chưa đối soát thì nút bị khóa và hiện điều kiện còn vướng.
