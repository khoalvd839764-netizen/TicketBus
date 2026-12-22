# FE07 · Web Admin: đối soát, chặn, nợ, nghi vấn và báo cáo lõi

Thuộc: P10 · Cần trước: FE06 · Quy tắc chung: [README](README.md)

- **Đối chiếu:** ảnh và số đo từng khung ở [figma](../../docs/07-ui-ux/figma/README.md), nhóm FE07 (25 khung).
- Đối soát ca: AE2, AE6, AE7, AE14, AE15, AE16 ([shift-reconciliation](../../docs/04-functions/shift-reconciliation.md)), đóng ca cưỡng bức khi POS hỏng hoặc mất: AE18, mở từ AE2. Không hiện số phải nộp trước khi nhập số đếm được.
- Thẻ, chặn, nợ: AC1, AC6–AC8. Lượt nghi vấn: AC4, AC10.
- Tổng quan: AA1, AB5, AD7. Báo cáo chung, nợ, đối soát: AA7, AA12, AA13 · AC5, AC12, AC13 · AE3, AE11, AE12. Báo cáo cùng loại dùng một component, khác nhau ở phạm vi dữ liệu.
- Ô lấy số từ phần mốc 2 (đúng lịch, thiếu người, khiếu nại, chờ duyệt) ẩn tới khi có API.
- Xong khi: nhập thiếu tiền → ca báo lệch → người khác xử lý; người đã nhận tiền bị khóa phần xử lý; lọc và xuất báo cáo chạy đúng với bản giả lập. Nối server thật kiểm ở [TS02](../test/TS02-offline-va-e2e-moc-1.md).
