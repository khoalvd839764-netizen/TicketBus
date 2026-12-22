## POS cầm tay, đầu đọc cửa ra, giá theo bậc số trạm, sơ đồ lộ trình
- Ngày: 2026-12-21 · Gói: P01, P04, P05, P08, P10, P12 · Công cụ: Claude Code + Figma Make (qua trình duyệt) · Trạng thái: xong phần docs; demo Make chờ review

### Kết quả
- Chốt và ghi vào docs: [đặc tả 8.13](../../docs/00-dac-ta-tong-quan.md) (POS cầm tay kho chung, ca theo phân công, đầu đọc cửa ra cố định), [8.14](../../docs/00-dac-ta-tong-quan.md) (giá theo bậc số trạm thay vùng), [8.15](../../docs/00-dac-ta-tong-quan.md) (sơ đồ lộ trình thay bản đồ). Giao diện lên 19 màn.
- Demo Figma Make đã có các phần trên; link và giới hạn: [07-ui-ux – Demo Figma Make](../../docs/07-ui-ux/README.md).

### Quyết định và lý do
- Lý do và phương án không chọn: ghi ở đặc tả 8.13–8.15.
- Mở ca POS cần mạng (hệ quả của máy kho chung: phải lấy phân công từ server). Người dùng chưa xác nhận riêng điểm này; nếu cần mở ca offline thì phải cho máy cache phân công.

### Kiểm tra
- Bấm thử trên Make: sơ đồ lộ trình tới trạm cuối, nút "Đã đến ✓", đầu đọc cửa ra (7 trạm → hoàn 5.000đ), cột "Cách tính" ở Admin. Chưa kiểm: màn cấu hình bậc giá trong Admin, POS `soatve.150`, nút "Hoàn tác" (Make báo đã sửa).
- Docs: đã grep `FareZones`, "vùng", "biển số theo thiết bị" để sửa hết chỗ cũ.

### Còn lại, rủi ro, câu hỏi mở
- Câu hỏi mở (Make đã làm, docs chưa chốt): lịch trình chuyến có giờ khởi hành dự kiến trên POS; lượt thủ công có lý do "Người cao tuổi từ 60" (docs: người cao tuổi miễn vé qua QR CCCD, lượt thủ công cho trẻ dưới 6 tuổi).
- Giá trị tự đặt, cần đo/chốt lại: ghép lượt xuống trong 3 giờ, nghi vấn khi trạm POS lệch GPS quá 3 trạm, anti-passback quẹt xuống 10 phút.
- Prototype Figma Design (17 màn) chưa có 2 màn mới: TODO ở 07-ui-ux.
- Chưa sửa: Use Case, sơ đồ tuần tự (P01 chưa vẽ).
- Bản đề xuất PDF (`docs/src/build_de_xuat_pdf.py`) vẫn ghi 17 màn và `FareZones`; chưa sửa, chưa build lại (hỏi người dùng có cần cập nhật bản đề xuất không).

## App Hành khách theo luật giá số trạm (gợi ý 1–3)
- Ngày: 2026-12-21 · Gói: P01, P07, P12 · Công cụ: Claude Code + Figma Make · Trạng thái: xong phần docs; demo Make chờ review

### Kết quả
- Chốt số dư tối thiểu, thẻ "Chuyến đang đi", lịch sử ghép lượt lên/xuống: [đặc tả mục 4](../../docs/00-dac-ta-tong-quan.md) (App Hành khách với tuyến theo số trạm, thông báo đẩy); lý do khiếu nại mới ở [complaint](../../docs/04-functions/complaint.md).
- Demo Make đã có cả 3, thử ở Tài khoản → Tình huống demo.

### Kiểm tra
- Bấm thử: quẹt lên tuyến 150 → trang chủ hiện "Chuyến đang đi · Đã thu 15.000đ · hoàn tới 9.000đ", ví 85.000đ → 70.000đ. Chưa kiểm: cảnh báo số dư 8.000đ, lịch sử ghép, lý do khiếu nại.

### Còn lại, rủi ro, câu hỏi mở
- Gợi ý 4–6 chưa chốt: xem trước giá theo trạm, mở QR nhanh (lối tắt/widget), chế độ chữ to.
- 8 gợi ý App Hành khách cũ (handoff 2026-12-16 trong `2026-12-small-design.md`) vẫn chưa đưa vào đặc tả dù Make đã làm phần lớn.

## Chốt 8 gợi ý App Hành khách cũ
- Ngày: 2026-12-21 · Gói: P01, P07 · Công cụ: Claude Code · Trạng thái: xong

### Kết quả
- Ghi ở [đặc tả mục 4 – App Hành khách, quy tắc chung](../../docs/00-dac-ta-tong-quan.md); cache offline thêm vào bảng mức offline ở [online-offline](../../docs/00-architecture/online-offline.md). Gợi ý "xem trước giá" (gợi ý 4 hôm nay) đã gộp vào đây.
- Đóng câu hỏi mở ở `2026-12-small-design.md` (mục Metro, 2026-12-16).

### Còn lại, rủi ro, câu hỏi mở
- Demo Make chưa có: đánh giá chuyến, xem trước giá theo trạm, trạng thái giao dịch nạp tiền (chưa kiểm). Gợi ý 5–6 (mở QR nhanh, chữ to) vẫn chưa chốt.

## Cộng dồn ưu đãi, thu khi lên theo giá đã áp ưu đãi; bổ sung App Hành khách trên Make
- Ngày: 2026-12-21 · Gói: P01, P04, P07, P12 · Công cụ: Claude Code + Figma Make · Trạng thái: xong

### Kết quả
- Luật ghi ở [đặc tả mục 5 – Cộng dồn](../../docs/00-dac-ta-tong-quan.md) và [fare-calculation](../../docs/04-functions/fare-calculation.md). Lý do: đúng thứ tự 6 bước đã chốt; HSSV không bị thu và đòi số dư theo giá tối đa gốc.
- Make: thêm xem trước giá theo trạm, theo dõi nạp tiền, đánh giá chuyến; sửa luật giá ở App Hành khách, POS, Admin.

### Kiểm tra
- Bảng giá tuyến 150 (tài khoản HSSV, 1 trạm): giá thực 3.000đ, thu khi lên 7.000đ, hoàn 4.000đ, tối thiểu khi lên 7.000đ — đúng luật. Chưa kiểm: trạng thái nạp tiền, đánh giá chuyến, số trên POS/đầu đọc.

### Còn lại, rủi ro, câu hỏi mở
- "Sau 20h" giảm giá thấp điểm chưa rõ kết thúc lúc nào (Make coi 0h là giờ thường); chốt khi cấu hình `TimeBands`.

## App Quầy: tra cứu theo chuyến, gợi ý nạp, đổi thẻ lỗi, phiếu hướng dẫn
- Ngày: 2026-12-21 · Gói: P01, P09, P12 · Công cụ: Claude Code + Figma Make · Trạng thái: xong phần docs; demo Make chờ review

### Kết quả
- Ghi ở [card-lifecycle](../../docs/04-functions/card-lifecycle.md) (Nạp tiền, Tra cứu, Đổi thẻ lỗi, Phiếu hướng dẫn), đặc tả mục 4 (App Quầy) và mục 5 (Thẻ NFC); ERD thêm lý do blacklist `REPLACED`.
- Quầy không hoàn tiền tại chỗ: giữ luật hai người kiểm soát và không sửa bản ghi gốc.

### Kiểm tra
- Make, Nạp tiền mẫu "Số dư thấp" (8.000đ): hiện "Tuyến hay đi: 150 · cần tối thiểu 15.000đ khi lên", mệnh giá nhanh từ 20.000đ. Chưa kiểm: tra cứu theo chuyến, đổi thẻ lỗi, phiếu in.

### Còn lại, rủi ro, câu hỏi mở
- Đã sửa câu chữ Make thành "Còn thiếu 7.000đ so với mức tối thiểu khi lên" (App Quầy và App Hành khách).
- Gợi ý "kiểm két giữa ca" chưa chốt.

## Web Admin: tài khoản, lịch chạy, sinh ca, phân ca tuần, điều độ, kế hoạch so với thực tế
- Ngày: 2026-12-21 · Gói: P01, P05, P10, P12 · Công cụ: Claude Code + Figma Make · Trạng thái: xong phần docs; Make dở dang

### Kết quả
- Docs: [timetable-dispatch](../../docs/04-functions/timetable-dispatch.md) (file mới), [đặc tả 8.16](../../docs/00-dac-ta-tong-quan.md), mục 3, 4, 7; RBAC; ERD (`Timetables`, `PlannedTrips`, `ShiftAssignmentTrips`, `StaffAbsences`, `OpsSettings`, `Trips.planned_trip_id`); POS tải chuyến dự kiến khi mở ca. Đóng câu hỏi mở "lịch trình chuyến trên POS".
- Tham khảo: Optibus, HASTUS (Giro), Trapeze, IBI/Conveyal Data Tools (GTFS). Bỏ tối ưu tự động số xe/số người.

### Sự cố trên Make
- Prompt đầu (có "gửi link/OTP", "audit log") khiến Make đề xuất nối backend Payload; thẻ Create đã được bấm (không phải Claude bấm), Make chuyển sang Next.js + Payload và đòi khóa Twilio. Theo lệnh người dùng: đã "Delete data and restore" (xóa vĩnh viễn CMS Payload) về bản 12:41, Make tạo bản 12:52.
- Bài học: prompt Make phải ghi rõ "chỉ prototype phía client, không backend, không đăng nhập/OTP thật, không đổi framework".

### Còn lại, rủi ro, câu hỏi mở
- Prompt Admin (bản có ràng buộc không backend) đã gửi nhưng Make hết AI credit đến 1/1; chưa chạy. Gửi lại sau khi credit reset, hoặc tự làm demo theo cách khác.
- Chưa kiểm tra: biến môi trường Twilio có còn lưu trong Settings của file Make không (form chưa được điền).
- Ngưỡng `OpsSettings` (giờ làm tối đa, nghỉ tối thiểu, lệch ghép chuyến 30 phút) là mặc định ban đầu, cần chốt.
