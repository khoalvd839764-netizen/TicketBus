<!-- setupduan:start -->
## Quy trình cho mọi AI

### Trước khi làm
1. Đọc `context/INDEX.md`, rồi chỉ đọc những file nó dẫn tới cho task hiện tại.
2. Xem `context/PACKAGES.md` và các handoff gần nhất liên quan.
3. Cần kỹ năng theo lĩnh vực thì xem `skills/README.md`.

### Trong khi làm
- `docs/` là định nghĩa chuẩn của dự án. Nếu yêu cầu hoặc code mâu thuẫn với docs thì hỏi, không tự chọn.
- Thay đổi kiến trúc, quyền, schema, API hay chức năng thì cập nhật docs trong cùng task.
- Không ghi mật khẩu, API key, token vào docs hay context.

### Ghi tài liệu có chọn lọc (docs, context, handoff)
- Mỗi thông tin chỉ có **một nơi chuẩn**. Trước khi ghi, tìm xem đã có chưa; có rồi thì dẫn link tới đó, không chép lại hay diễn giải lại.
- Chỉ ghi điều AI sau cần mà **không tự suy ra được** từ code, docs hay git: quyết định và lý do, ràng buộc, việc dở dang, câu hỏi còn mở, rủi ro.
- Không ghi: điều đọc được từ code; tóm tắt lại docs; nhật ký từng bước đã làm; danh sách file đã đổi khi git đã ghi.
- Sửa docs thì chỉ sửa đúng chỗ thay đổi, không viết lại phần còn đúng. Đổi quyết định thì sửa ở nguồn chuẩn; nơi khác chỉ link.
- Viết ngắn: gạch đầu dòng, mỗi dòng một ý. Mục không có gì để ghi thì bỏ.

### Kết thúc task (bắt buộc)
Task chưa xong khi chưa report:
1. Viết handoff theo `context/handoffs/README.md`.
2. Cập nhật trạng thái trong `context/PACKAGES.md`.
3. Có tài liệu mới thì thêm vào `context/INDEX.md`.

Task dừng giữa chừng cũng phải report. Task chỉ hỏi đáp, không đổi gì thì không cần.
<!-- setupduan:end -->
