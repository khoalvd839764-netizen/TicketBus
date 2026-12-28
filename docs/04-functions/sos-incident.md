# Báo khẩn cấp và sự cố chuyến (`sos-incident`)

Tính năng: bổ sung ngoài F1–F12 · Gói: P05, P08, P10 · Trạng thái: người dùng yêu cầu và cho làm ngay (2026-12-24).

Nhân viên xe giữ nút SOS trên POS, Quản lý đơn vị thấy cảnh báo trên Web Admin. SOS **không thay** việc gọi 113, 114, 115 và không tự đổi ca.

## Loại
| `kind` | Nhóm | Hiển thị |
|---|---|---|
| `UNSPECIFIED` | chưa chọn | Chưa rõ loại |
| `ASSAULT` | khẩn cấp | Hành hung, gây rối |
| `MEDICAL` | khẩn cấp | Cấp cứu y tế |
| `FIRE` | khẩn cấp | Cháy, khói |
| `ACCIDENT` | khẩn cấp | Tai nạn |
| `BREAKDOWN` | vận hành | Xe hỏng, không chạy tiếp được |
| `OTHER` | | Việc khác |

## Luồng
1. **Bấm (POS):** có ca đang mở thì màn quét và màn bắt đầu chuyến có nút SOS. Phải **giữ 2 giây**, thả sớm thì hủy. Đủ 2 giây: tạo mã báo (UUID trên máy), lưu vào máy, gửi ngay với loại `UNSPECIFIED`, rồi mở màn SOS. Không chờ GPS: kèm vị trí biết gần nhất nếu có.
2. **Sau khi gửi:** màn SOS cho chọn loại, gọi 113, 114, 115, và "Tôi bấm nhầm".
3. **Cảnh báo (Web Admin):** Quản lý đơn vị của xe thấy hộp thoại kèm tiếng báo trong vài giây: loại, tuyến, biển số, người bấm, giờ bấm, vị trí.
4. **Nhận:** bấm "Đã nhận" → POS hiện "Quản lý đã nhận" kèm tên.
5. **Quản lý Trung tâm** (cả hai phạm vi; người dùng chốt 2026-12-24; luôn thấy thẻ góc màn ngay khi có báo động):
   - Khẩn cấp và chưa chọn loại: hộp thoại ngay, cùng lúc với đơn vị, tới khi có người nhận.
   - `BREAKDOWN`, `OTHER`: chỉ hiện hộp thoại khi quá `SOS_ESCALATE_SECONDS` (mặc định 120) chưa ai nhận.
6. **Đóng:** Quản lý đơn vị hoặc Trung tâm bấm "Đã xử lý", **bắt buộc ghi cách xử lý**.

`NEW` → `ACKNOWLEDGED` → `RESOLVED`. `NEW` được đóng thẳng (báo nhầm, đã gọi điện xong).

## Tab "Báo động SOS" (Web Admin)
Người dùng yêu cầu 2026-12-24. Quản lý đơn vị thấy xe của đơn vị; Trung tâm thấy mọi đơn vị; Admin chỉ xem (không nhận, không đóng).
- Danh sách mọi báo động, mới nhất trước: lúc bấm, loại, tuyến và xe, trạng thái, ai nhận và nhận sau bao lâu, cách xử lý.
- Lọc theo loại và khoảng ngày; nhận, đóng ngay trên dòng.
- Trong tab này không chồng thẻ góc màn lên bảng; hộp thoại báo động mới vẫn hiện.

## Quy tắc
- Máy không tự hủy được báo động. "Tôi bấm nhầm" chỉ gắn cờ `false_alarm`, quản lý xác nhận bằng cách đóng; khi đóng cũng tự đánh dấu bấm nhầm được.
- Gửi trùng mã báo chỉ tạo một bản ghi; gửi lại không ghi đè loại hay cờ đã có.
- **Mất mạng:** POS hiện "CHƯA GỬI ĐƯỢC, hãy gọi điện", tự gửi lại mỗi 5 giây, kể cả sau khi mở lại app. Không bao giờ báo "đã gửi" khi server chưa trả lời.
- Nhận và đóng ghi audit log. Vị trí chỉ lưu cùng bản ghi báo động.

## Bổ sung ca gấp
SOS chỉ báo. Xe hỏng thì làm theo quy trình có sẵn ở [timetable-dispatch](timetable-dispatch.md) (kết thúc chuyến "Xe gặp sự cố", kết ca, tạo ca trên xe thay thế, khách chuyển xe). Hộp cảnh báo có nút mở màn phân ca; người chạy xe thay thế nhận ca ở lần đăng nhập POS sau.

## Triển khai
- Bảng `incidents` (migration `0025_incidents`): [ERD](../diagrams/erd/erd.md). `trip_id` không đặt khóa ngoại vì chuyến có thể còn nằm trong hàng đợi của máy.
- API: [moc-4](../06-api/moc-4.md) mục "Báo khẩn cấp". Server ở `pos_ops` (`incident_router`, `incident_service`).
- POS: `lib/sos.ts` giữ trạng thái gửi và hỏi lại (lưu kho khóa); `app/sos.tsx` là màn SOS.
- Web Admin: hỏi server mỗi 5 giây (chưa có đẩy tức thời). Chỉ báo được khi đang mở web.

## Giới hạn đã biết
- Không có SMS hay gọi tự động khi mất mạng; không ghi âm, không camera.
- App Hành khách và App Nhân viên không có nút SOS (tránh báo giả, tài xế không bấm khi lái).

## Tiêu chí nghiệm thu
- Thả trước 2 giây không gửi gì.
- Quản lý đơn vị khác không thấy, không nhận được báo động.
- Tắt mạng rồi bấm: POS báo chưa gửi; có mạng lại thì tự gửi đúng một bản ghi.
- Bấm "Đã nhận" trên web thì POS đổi trạng thái trong 10 giây.
