# Hệ thống làm gì và không làm gì?

Quyết định gốc: [đặc tả 8.9](../00-dac-ta-tong-quan.md). Quyền từng vai trò: [03-rbac](../03-rbac/README.md).

## LÀM (In-scope)

| Phần | Tính năng |
|---|---|
| **App Hành khách** | Đăng ký, đăng nhập; ví và nạp tiền; mã QR đi xe; vé ngày, tuần, tháng; thẻ NFC của mình và người thân, mã QR cho con; ưu đãi học sinh, sinh viên; xác nhận xuống xe để hoàn tiền; lịch sử, khiếu nại; tra cứu tuyến, giá, độ đông; tìm địa điểm, gợi ý tuyến và hướng dẫn đi theo bước; báo xe đón; phản ánh dịch vụ |
| **App Soát vé (POS)** | Mở, kết ca và chuyến; quét QR, thẻ NFC, CCCD; bán vé lẻ tiền mặt; kêu báo khi khách bấm xuống xe, thấy số khách chờ ở trạm tới; nút SOS; **soát vé khi mất mạng rồi đồng bộ sau** |
| **Đầu đọc cửa ra** | Khách quẹt khi xuống xe để được hoàn tiền trên tuyến tính giá theo số trạm |
| **App Quầy** | Làm, đổi, trả, khóa thẻ; nạp tiền mặt; nhận hồ sơ ưu đãi; nhận bàn giao tiền ca |
| **App Nhân viên** | Xem lịch làm, lương tạm tính; xin nghỉ; báo lỗi kỹ thuật |
| **Web Admin** | Đơn vị vận tải, hợp đồng, xe; tuyến, giá, chính sách và duyệt thay đổi; nhân viên, thiết bị; lịch chạy, phân ca, điều độ; đối soát tiền, ghi nhận nộp ngân hàng; đơn giá, thưởng theo mốc và khoản phụ cấp/điều chỉnh; nợ, thẻ bị chặn, lượt nghi vấn; khiếu nại, phản ánh dịch vụ; báo động SOS; báo cáo |

**Cốt lõi, ưu tiên làm trước:** soát vé cả khi mất mạng, QR động chống chụp lại, ví và sổ cái, đối soát ca.

**Có trong hệ thống nhưng chạy giả lập:** cổng thanh toán, định danh điện tử (eKYC), mã OTP; in biên lai (hiện trên màn hình).

**Có viết code nhưng chưa kiểm thử trên thiết bị thật:** đọc thẻ NFC trên App Soát vé, đầu đọc cửa ra và App Quầy. Chưa có máy có NFC nên demo bằng nút giả lập chạm thẻ; phần xử lý phía sau (thẻ, ví, chặn, đồng bộ) vẫn chạy thật và được kiểm thử.

## KHÔNG LÀM (Out-of-scope)

- Tự động tối ưu số xe, số người khi xếp lịch.
- Quyết toán tiền trợ giá giữa Trung tâm và đơn vị vận tải; hệ thống chỉ cung cấp báo cáo.
- Đấu thầu, ký hợp đồng với đơn vị vận tải; hệ thống chỉ lưu hồ sơ sau khi đã ký.
- Triển khai thật cho người dùng thật; chỉ chạy bản demo.
- Đọc chỉ dẫn từng ngã rẽ (app có vẽ đường đi bộ theo phố), dự báo số phút xe tới trạm, gợi ý chuyển từ hai lần trở lên.
- Mọi mục trong "Hướng phát triển" dưới đây.

## HƯỚNG PHÁT TRIỂN (tạm thời chưa làm)

- Ứng dụng cho iOS; hiện chỉ có Android.
- Sửa trạm, lộ trình và thêm tuyến ngay trên bản đồ, đổi lộ trình tạm thời ([thiết kế](../../context/plan-sua-tuyen-tren-ban-do.md)). Hiện trạm và đường chạy nạp từ dữ liệu OpenStreetMap; Web Admin đổi được tên, nhóm giá, cách tính giá, cách xác nhận xuống của tuyến, qua Admin duyệt.
- Bản đồ trên Web Admin, gồm bản đồ điểm sóng yếu; nhập, xuất lịch chạy GTFS.
- Khách thấy vị trí xe buýt trên bản đồ ([kế hoạch đã duyệt](../../context/plan-vi-tri-xe-cho-khach.md), chưa có code).
- Tích hợp Metro, dùng chung một vé cho xe buýt và Metro.
- Tích hợp AI: đếm số người trên xe theo thời gian thực, dự báo đông khách, chatbot. Hiện độ đông chỉ là số ước tính theo tuyến, chuyến từ lượt quét vé, không gắn với cá nhân.
- Tính lương chuẩn, gồm thuế, bảo hiểm, phạt tiền. Hiện chỉ có lương tạm tính theo số chuyến hoặc số giờ, thưởng theo mốc và phụ cấp/khoản riêng do quản lý duyệt.
- Thanh toán tự xác nhận qua cổng (webhook; MoMo, VNPay, payOS): hiện chỉ có VietQR khách tự xác nhận ([đặc tả](../00-dac-ta-tong-quan.md), mục Nạp tiền). Định danh thật (VNeID), gửi SMS thật.
- Thông báo đẩy lên điện thoại. Hiện thông báo chỉ hiện khi mở app.
