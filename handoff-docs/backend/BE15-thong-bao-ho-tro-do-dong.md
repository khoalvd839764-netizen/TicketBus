# BE15 · Thông báo, hỗ trợ kỹ thuật, độ đông

Thuộc: P03, P06 · Cần trước: BE08, DB06 · Quy tắc chung: [README](README.md)

- Làm: thông báo trong app (danh sách thông báo: [đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md)); yêu cầu hỗ trợ ([support-ticket](../../docs/04-functions/support-ticket.md)); độ đông theo lượt lên của chuyến đang chạy và đánh giá của khách.
- Làm đầu mốc 2: hàm ghi thông báo ở `identity` để BE11–BE14 gọi.
- Độ đông là ước tính, vì tuyến đồng giá không có lượt xuống; ngưỡng Vắng, Vừa, Đông cấu hình được.
- Xong khi: lượt offline thành nợ thì khách mở app thấy thông báo sau khi POS đồng bộ.
