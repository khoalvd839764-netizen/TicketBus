# TL02 · Sơ đồ UML thiết kế (Tuần tự, Trạng thái, Lớp, Thành phần, Triển khai, Hoạt động)

Thuộc: P01 · Cần trước: TL01 · Quy tắc chung: [README](README.md)

- **Tuần tự & Trạng thái (nên xong trước `BE03`, `BE04` để làm thiết kế cho code):**
  - Tuần tự: quét online · mất mạng rồi đồng bộ · đăng ký khóa và ký QR · kết ca, bàn giao, xử lý lệch · xác nhận xuống bằng app · hồ sơ HSSV (2 người kiểm soát) · soạn và duyệt giá.
  - Trạng thái: ca, thẻ, đơn nghỉ, đơn vị vận tải, yêu cầu thay đổi, khiếu nại, yêu cầu hỗ trợ (tên trạng thái theo [04-functions](../../docs/04-functions/README.md) và [ERD](../../docs/diagrams/erd/erd.md)).
- **Lớp, Thành phần, Triển khai & Hoạt động:**
  - Lớp: tầng `domain` của 6 module (mỗi module 1 hình, từ ERD và [ranh giới module](../../docs/00-architecture/README.md)); nếu code sau này khác thì đối chiếu lại ở `TL04`.
  - Thành phần và Triển khai theo ký hiệu UML từ [kien-truc-tech-stack](../../docs/00-architecture/kien-truc-tech-stack.md).
  - Hoạt động: vẽ lại 9 luồng ở [luong-nghiep-vu](../../docs/01-overview/luong-nghiep-vu.md) theo ký hiệu UML, có làn theo tác nhân.
- Xong khi: mọi sơ đồ lưu trong `docs/diagrams/<loại>/`, render ra SVG sạch, tên bảng/trạng thái/vai trò khớp docs, cập nhật mục 3 của `danh-sach-yeu-cau.md`.
