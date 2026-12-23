# Requirements

Trạng thái: chức năng đã chốt ở mức tính năng; phi chức năng mới có vài chỉ tiêu.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 2, 5](../00-dac-ta-tong-quan.md).

## Yêu cầu chức năng theo ưu tiên
| Ưu tiên | Tính năng |
|---|---|
| Cốt lõi | F1 POS Online-First + Offline Fallback · F2 Chống dùng trùng offline · F3 QR động ký trên thiết bị · F4 Màn hình soát vé thống nhất · F5 Sổ cái + đối soát ca |
| Nên làm | F6 Fare Capping · F7 Transfer Window · F8 Nhóm giá & chính sách cấu hình · F9 eKYC/thẻ ưu đãi · F10 Hỗ trợ bao trùm · F11 Bản đồ tuyến + độ đông (đã có demo bản đồ) · F12 Tìm địa điểm và gợi ý tuyến |

## Phi chức năng
- Soát vé < 1 giây/khách (F4).
- Server không trả lời trong 700 ms thì POS hiện kết quả offline (F1); 3 lỗi liên tiếp thì Circuit Breaker giữ chế độ offline. Chi tiết: `docs/00-architecture/online-offline.md` (Chuyển chế độ trên POS).
- QR đổi mỗi 30–60 giây, xác thực được khi offline (F3).
- Đồng bộ idempotent: gửi lại không tạo giao dịch trùng (F2).
- POS lưu tối đa 50.000 lượt chưa đồng bộ. Hàng đợi chưa đồng bộ quá 4 giờ thì cảnh báo tiếp viên; quá 24 giờ, hoặc blacklist cũ quá 24 giờ, thì không cho mở ca mới đến khi đồng bộ.

## Ràng buộc và giả định
- Chỉ Android giai đoạn này. Thanh toán và định danh là mock.
- App Soát vé và App Quầy dùng NFC có sẵn trên máy Android, chỉ đọc mã thẻ; đều có nút giả lập quẹt thẻ khi demo.
- Đọc thẻ NFC thật: có code, chưa kiểm thử vì chưa có thiết bị ([đặc tả 8.4](../00-dac-ta-tong-quan.md)); khi thử dùng thẻ ghi được bán phổ thông (NTAG213, 13,56 MHz). DESFire EV3 và xác thực AES ngoài phạm vi.
- Không dùng thẻ ngân hàng hay CCCD gắn chip để thử: các thẻ này thường đổi mã thẻ ngẫu nhiên mỗi lần chạm.
- App Quầy chạy trên máy tính bảng Android có NFC (triển khai thật). Máy demo hiện có (Xiaomi Pad 7) không có NFC: App Quầy demo bằng nút giả lập chạm thẻ / nhập mã thẻ. POS và đầu đọc cửa ra cũng demo bằng nút giả lập.
- Dữ liệu tuyến/trạm từ OpenStreetMap (ghi nguồn "© OpenStreetMap contributors").

## File con

- [ngoai-le-rang-buoc.md](ngoai-le-rang-buoc.md): trường hợp ngoại lệ, ràng buộc, rủi ro chấp nhận (dùng cho báo cáo).
- [danh-sach-yeu-cau.md](danh-sach-yeu-cau.md): 49 yêu cầu chức năng, 18 phi chức năng, đặc tả cần có trong môn và trạng thái (dùng cho báo cáo).
