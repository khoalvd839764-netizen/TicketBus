# FE02 · App Hành khách, phần lõi

Thuộc: P07 · Cần trước: FE00, FE01 · Quy tắc chung: [README](README.md)

- **Đối chiếu:** ảnh và số đo từng khung ở [figma](../../docs/07-ui-ux/figma/README.md), nhóm FE02 (15 khung).
- **Đã có giao diện** G1 và H1, H1 đang dùng số liệu mẫu ở `src/dev/homeSample.ts`. Còn lại: nối G1 sang G2, nối H1 với API rồi xóa số liệu mẫu, bỏ đường mở H1 không cần đăng nhập, và 13 khung khác.
- Khung (15 khung): G1, G2, G4 · H1, H2 · J1–J4 · K1, K2, K4 · L1, L2 · N1 (tài khoản, đăng xuất).
- H2: tự tăng sáng khi mở, mã to, nền trắng ([dynamic-qr](../../docs/04-functions/dynamic-qr.md)); vẽ QR từ dữ liệu giả lập, đổi mỗi 30 giây. Khóa và chữ ký thật làm ở [FE05](FE05-khoa-thiet-bi-qr-that.md).
- G1: nút "Xem tuyến và giá" ẩn tới khi có M4 ở [FE08](FE08-api-moc-2-app-hanh-khach-mo-rong.md). Xác thực danh tính (G3, G5, G6) và phần ghép lượt xuống (L1, L2, H1) cũng ở FE08; khách mới chỉ cần OTP là vào thẳng H1.
- Xong khi: đủ 15 khung khớp Figma, đủ trạng thái tải/rỗng/lỗi/mất mạng, chữ to 130% không vỡ; chạy trọn luồng đăng nhập → nạp tiền giả lập → mở QR → xem lịch sử ví & chuyến bằng bản giả lập của FE01.
