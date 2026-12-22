# Test

- Unit test nằm cạnh code và do chính gói đó viết. Thư mục này chỉ gồm test chạy qua nhiều phần.
- Tiêu chí lấy từ mục "Tiêu chí nghiệm thu" của từng file trong [04-functions](../../docs/04-functions/README.md), không tự đặt lại.
- Test không gọi dịch vụ bên ngoài. Báo cáo ghi đúng kết quả, kể cả test chưa qua hoặc chưa chạy.
- Ca có thẻ NFC chạy bằng nút giả lập; đọc thẻ thật ghi "chưa chạy, chưa có thiết bị", không ghi là đạt.
- Công cụ là đề xuất: pytest (backend), Playwright (web), Maestro (app Android).

Danh sách gói và thứ tự: [README gốc](../README.md#test). Yêu cầu nào do gói nào kiểm: [do-phu](../do-phu.md).
