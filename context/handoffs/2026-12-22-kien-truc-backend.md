## Rà kiến trúc backend theo giao diện, mở phạm vi ra toàn hệ thống
- Ngày: 2026-12-22 · Gói: P01–P13 · Trạng thái: docs xong; kế hoạch `handoff-docs/` chờ người dùng xem

### Kết quả
- Người dùng chốt làm toàn hệ thống, 6 module, đủ 4 tầng ở mọi module, phiên lưu ở server, thông báo chỉ hiện trong app (thông báo đẩy là hướng phát triển), OTP giả lập, vé lẻ không cần máy in: đặc tả 8.9, 8.23–8.25; ranh giới module ở `docs/00-architecture/README.md`.
- Kế hoạch chia lại thành 3 mốc, 43 gói: `handoff-docs/README.md`. **Bắt đầu từ FE00.** Gói FE08 cũ (ngoài phạm vi) đã bỏ, mã FE08 nay là việc khác.
- Figma: khung AE6 bỏ cột "Phải nộp" cho đúng `shift-reconciliation.md`.

### Kiểm tra
Đọc chữ mọi khung của 6 trang Figma bằng script, không xem ảnh từng khung. Script kiểm: link trong docs không hỏng; mọi bảng trong ERD có module và gói database; mọi khung Web Admin và POS có gói. ERD chưa render thử.

### Còn lại, câu hỏi mở
- Chi tiết do AI đề xuất, người dùng chưa phản hồi riêng: thứ tự 3 mốc; khiếu nại gồm nhiều lượt (màn AA10 có 8 lượt, trước đây chỉ một); khóa HMAC riêng từng máy; hẹn giờ trong backend; độ đông tính theo lượt lên; các bảng và cột mới trong ERD.
- Chưa duyệt riêng: `packages/` dùng chung (FE00), công cụ test.
- PDF đề xuất còn ảnh và phạm vi cũ.
- Đặc tả nay 28 màn, đã vẽ đủ.
- **`handoff-docs/` chưa đồng bộ hết** (người dùng yêu cầu để riêng): BE13 còn ghi "bốn loại" thay đổi (nay năm, thêm `COMPANY`); BE16 và TS07 chưa có BE17 ở "Cần trước"; DB02 chưa nêu ràng buộc người xác nhận khác người tạo tài khoản; DB03 chưa nêu 2 Admin, 2 Quản lý mỗi đơn vị, xe; FE03 chưa có nút "Xem tuyến"; FE07, FE10 chưa dẫn `.temp/chinh-figma.md`; TS04 chưa có luồng thêm đơn vị vận tải.
- Đơn vị vận tải (đặc tả 8.26): người dùng yêu cầu theo quy định ngoài đời; chi tiết trạng thái, mốc nhắc 90/30 ngày, bảng `Vehicles` do AI đề xuất. Căn cứ là Nghị định 158/2024 đọc trên trang bên thứ ba, chưa đối chiếu bản sửa 218/2026.
- Người dùng chọn làm full và chưa bận tâm hạn nộp; khối lượng lớn cho một người, nên giữ thứ tự 3 mốc.

## File trả lời câu hỏi cho báo cáo
- Ngày: 2026-12-22 · Gói: P11 · Trạng thái: dở dang
- Người dùng cần các file markdown trả lời từng câu hỏi, sẽ đưa lần lượt. Đã có trong `docs/01-overview/`: `bai-toan.md`, `pham-vi.md`, `nguoi-dung.md`, `luong-nghiep-vu.md`; `docs/03-rbac/duoc-lam-khong-duoc-lam.md`; `docs/05-database/mo-hinh-cot-loi.md`; `docs/02-requirements/ngoai-le-rang-buoc.md`, `danh-sach-yeu-cau.md` (có bảng đặc tả còn thiếu của môn); `docs/00-architecture/kien-truc-tech-stack.md`.
- Quyền chốt thêm qua hỏi đáp: `docs/03-rbac/README.md` mục "Quy tắc". Thu ngân tra cứu khách có ngữ cảnh (người dùng đổi từ tra cứu tự do cùng ngày). AI tự thêm, chưa được phản hồi riêng: tìm bằng số điện thoại kèm OTP khi khách mất thẻ, lịch sử chuyến chỉ mở khi khiếu nại, quyền cố định của người quản lý thẻ hộ.

## Sửa Figma theo quyền mới, thêm đơn vị vận tải và xe; xuất tài nguyên
- Ngày: 2026-12-22 · Gói: P12 · Trạng thái: chờ người dùng xem
- Khung mới, phím mở và tài nguyên đã xuất: `docs/07-ui-ux/README.md`. Bản trước khi sửa: Version history của Figma, "Trước khi sửa theo quyền mới và thêm đơn vị vận tải, xe".
- Kiểm: script báo Web Admin không khung nào chồng, tràn hay trỏ sai; đã xem ảnh phần lớn khung mới. Chưa bấm thử bằng Present, chưa đo tương phản.
- Tự đổi khi vẽ: nhóm menu "Chỉ xem" của Quản lý Trung tâm thành "Đối tác"; số điện thoại mẫu ở Quầy là `0900 000 456`; xe `51B-112.05` là xe hết hạn phù hiệu.
- PDF đề xuất và ảnh trong `docs/src/` còn theo bản cũ.

## Sơ đồ và đặc tả Use Case
- Ngày: 2026-12-22 · Gói: P01, P11 · Trạng thái: chờ người dùng xem
- `docs/diagrams/usecase/`. Danh sách và quan hệ nằm trong biến `UC`, `D` của `docs/src/build_usecase.py`; phần đặc tả và bảng trong README viết tay sau lần sinh đầu, sửa trực tiếp.
- Quyết định: việc duyệt (đơn nghỉ, thay đổi, yêu cầu hỗ trợ) là use case riêng, không dùng «extend», vì do người khác làm vào lúc khác.
- Kiểm: script không báo đường nối đè hình; đã xem ảnh cả 7 sơ đồ. File `.puml` chưa mở thử bằng PlantUML.
- Chưa đối chiếu mẫu đặc tả của giảng viên.
