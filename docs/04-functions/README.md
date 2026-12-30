# Functions

Trạng thái: 23 file chức năng, đều đã có code; cây phân rã chức năng (BFD) 7 nhóm, 27 chức năng ở báo cáo, Bảng 4.1; phần chưa thử trên thiết bị thật ghi ở [pham-vi](../01-overview/pham-vi.md).

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 2, 4, 5](../00-dac-ta-tong-quan.md).

## Danh sách chức năng và gói
| Chức năng | Tính năng | Gói |
|---|---|---|
| Đăng ký, đăng nhập, eKYC (mock) | F9 | P03 |
| Cấp chứng chỉ thiết bị, sinh QR động ký ECDSA | F3 | P03, P07 |
| Ví, nạp tiền (mock), sổ cái `WalletTransactions` | F5 | P04 |
| Tính giá 6 bước (bậc số trạm, vé kỳ, thấp điểm, ưu đãi, chuyển tuyến, trần) rồi trừ ví/thẻ | F6, F7, F8 | P04 |
| Xác nhận xuống xe trên app hoặc đầu đọc cửa ra, hoàn chênh | F6 | P04, P07, P08, P10 |
| Mua vé ngày/tuần/tháng | F8 | P04, P07 |
| Mở/kết ca, soát vé QR/NFC/CCCD, Xanh/Vàng/Đỏ | F1, F4 | P05, P08 |
| Offline: Anti-Passback, Blacklist cục bộ, hàng đợi đồng bộ, ghi nợ | F1, F2 | P05, P08 |
| Đồng bộ idempotent, tính lại giá, hoàn chênh | F2, F5 | P05 |
| Bán thẻ, nạp tiền tại quầy, đọc thẻ bằng App Quầy, khóa thẻ | F10 | P04, P09 |
| Bán vé lẻ giấy trên POS (tiền mặt, in biên lai) | F10 | P05, P08 |
| Hồ sơ thẻ ưu đãi (tiếp nhận, duyệt, in) | F9 | P03, P09, P10 |
| Xác minh người cao tuổi (CCCD) và trẻ em (đi kèm, mã QR in) | F9, F10 | P05, P07, P08 |
| Thẻ người thân quản lý hộ | F10 | P04, P07 |
| Bản đồ tuyến, độ đông | F11 | P06, P07, P10 |
| Tìm địa điểm, gợi ý tuyến, dẫn đường | F12 | P06, P07 |
| Báo xe đón | F12 | P05, P07, P08 |
| Dashboard, đối soát ca, báo cáo | F5 | P10 |
| Tài khoản nhân viên, lịch chạy, sinh ca, phân ca tuần, điều độ, kế hoạch so với thực tế | F5 | P10 (P05 phần phân công) |
| Duyệt thay đổi giá, chính sách, tuyến, hoàn tiền | F8 | P10 |
| App Nhân viên: ca, chuyến, lương tạm tính, xin nghỉ | F5 | P13, P10 |
| Đơn vị vận tải: tham gia, hợp đồng, xe, tạm ngừng, chấm dứt | F5 | P03, P06, P10 |
| Yêu cầu hỗ trợ kỹ thuật | F5 | P10, P13 |
| Ghi nhận và duyệt máy POS, đầu đọc cửa ra, máy quầy | F1, F5 | P03, P08, P10 |
| Báo khẩn cấp và sự cố chuyến (SOS) | F5 | P05, P08, P10 |
| Phản ánh dịch vụ | F5 | P07, P10 |
| Ghi nhận nộp tiền ca vào ngân hàng | F5 | P05, P10 |

## Mỗi chức năng một file
Tên `docs/04-functions/<slug>.md`, gồm: đầu vào, đầu ra, luồng chính, trường hợp lỗi, tiêu chí nghiệm thu. Sơ đồ tuần tự đặt ở `docs/diagrams/sequence/`.

## File con
- [auth-ekyc.md](auth-ekyc.md): đăng ký, đăng nhập (OTP / mật khẩu / phiên), đổi máy, đặt lại mật khẩu và eKYC giả lập.
- [pass-purchase.md](pass-purchase.md): mua vé ngày/tuần/tháng, kích hoạt, hủy hoàn 100% và lượt offline về sau.
- [route-map-crowding.md](route-map-crowding.md): tra cứu tuyến, bản đồ, ngưỡng độ đông Vắng/Vừa/Đông và đánh giá chuyến.
- [journey-planning.md](journey-planning.md): tìm địa điểm, gợi ý tuyến đi thẳng hoặc chuyển một lần, giá ước tính.
- [pickup-request.md](pickup-request.md): khách ở trạm báo xe đón, POS xe sắp tới thấy số khách chờ.
- [scan-ticket.md](scan-ticket.md): soát vé trên POS (QR, NFC, CCCD, vé lẻ, lượt thủ công).
- [offline-sync.md](offline-sync.md): đồng bộ xuống/lên, server xử lý sự kiện, phát hiện gian lận.
- [fare-calculation.md](fare-calculation.md): tính giá một lượt, trường hợp biên.
- [sos-incident.md](sos-incident.md): nút SOS trên POS, cảnh báo trên Web Admin.
- [exit-confirm.md](exit-confirm.md): xác nhận xuống bằng app (so vị trí điện thoại, trạm, xe), cấu hình bật/tắt các cách.
- [dynamic-qr.md](dynamic-qr.md): đăng ký thiết bị, nội dung QR, POS kiểm.
- [card-lifecycle.md](card-lifecycle.md): phát hành, nạp, tra cứu, báo mất, trả thẻ ở quầy.
- [age-verification.md](age-verification.md): xác minh người cao tuổi và trẻ em khi lên xe.
- [concession-application.md](concession-application.md): ưu đãi người cao tuổi, hồ sơ HSSV.
- [complaint.md](complaint.md): khiếu nại trừ tiền sai.
- [shift-reconciliation.md](shift-reconciliation.md): ca POS, ca quầy, bàn giao và đối soát tiền mặt.
- [timetable-dispatch.md](timetable-dispatch.md): tài khoản nhân viên, lịch chạy, sinh ca, phân ca tuần, điều độ, kế hoạch so với thực tế.
- [service-feedback.md](service-feedback.md): phản ánh thái độ, bỏ trạm, để quên đồ.
- [change-approval.md](change-approval.md): Quản lý Trung tâm (Khai thác) soạn, Admin duyệt.
- [staff-app.md](staff-app.md): App Nhân viên (ca, chuyến, lương tạm tính, xin nghỉ).
- [support-ticket.md](support-ticket.md): yêu cầu hỗ trợ kỹ thuật, IT đơn vị xử lý.
- [device-enrollment.md](device-enrollment.md): ghi nhận và duyệt máy nghiệp vụ, chặn máy cá nhân, nhận biết loại máy.
- [company-onboarding.md](company-onboarding.md): đơn vị vận tải tham gia, tạm ngừng, chấm dứt; hợp đồng và xe.
