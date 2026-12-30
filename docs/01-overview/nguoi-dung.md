# Ai sẽ dùng hệ thống?

Nguồn chuẩn: [đặc tả mục 3](../00-dac-ta-tong-quan.md) (tác nhân, vai trò), [03-rbac](../03-rbac/README.md) (quyền chi tiết).

## Hành khách

| Người dùng | Có tài khoản | Dùng gì | Làm gì |
|---|---|---|---|
| **Khách vãng lai** | Không | App Hành khách (không đăng nhập), hoặc không cần app | Xem tuyến, trạm, giá vé; mua vé lẻ bằng tiền mặt trên xe; người từ 60 tuổi quét CCCD để đi miễn phí |
| **Khách hàng** | Có | App Hành khách, thẻ NFC | Nạp tiền, đi xe bằng QR hoặc thẻ, mua vé ngày, tuần, tháng, quản lý thẻ người thân và mã QR của con, báo xe đón, xem lịch sử, khiếu nại, phản ánh dịch vụ |

## Nhân viên đơn vị vận tải

| Người dùng | Dùng gì | Làm gì |
|---|---|---|
| **Nhân viên xe** (tài xế, tiếp viên) | App Soát vé, App Nhân viên | Mở ca, soát vé, bán vé lẻ, bấm SOS, nộp tiền cuối ca; xem lịch, lương tạm tính, xin nghỉ |
| **Thu ngân** | App Quầy, App Nhân viên | Làm thẻ, nạp tiền mặt, nhận hồ sơ ưu đãi, nhận tiền ca xe; xem lịch, lương tạm tính, xin nghỉ |
| **Quản lý đơn vị** | Web Admin | Quản lý danh sách xe, phân ca, điều độ, duyệt đơn nghỉ, xử lý lệch tiền, ghi nhận nộp ngân hàng, xử lý SOS, trả lời phản ánh, xem báo cáo của đơn vị mình |
| **IT đơn vị** | Web Admin | Quản lý tài khoản nhân viên, thiết bị, xử lý yêu cầu hỗ trợ kỹ thuật |

## Trung tâm Quản lý Giao thông công cộng

| Người dùng | Dùng gì | Làm gì |
|---|---|---|
| **Quản lý Trung tâm, Khai thác** | Web Admin | Lập hồ sơ, hợp đồng đơn vị vận tải; soạn tuyến, giá, chính sách; lịch chạy |
| **Quản lý Trung tâm, Vé và khách hàng** | Web Admin | Duyệt hồ sơ ưu đãi; xử lý khiếu nại, nợ, lượt nghi vấn |
| **Admin** | Web Admin | Duyệt thay đổi giá, chính sách, tuyến, đơn vị vận tải mới; quản lý tài khoản quản lý và IT; xem báo cáo toàn hệ thống |

## Hệ thống ngoài (giả lập)

- **Cổng thanh toán** (giả lập): xử lý nạp tiền. Bản demo nạp bằng mã VietQR, khách tự xác nhận; chưa nối cổng thật ([pham-vi](pham-vi.md)).
- **Dịch vụ định danh** (VNeID, eKYC): xác thực danh tính khách hàng.

## Ghi chú

- Hệ thống có 6 vai trò đăng nhập: Khách hàng, Nhân viên xe, Thu ngân, Quản lý, IT đơn vị, Admin. Quản lý đơn vị và Quản lý Trung tâm là một vai trò; Trung tâm lại tách hai phạm vi ([03-rbac](../03-rbac/README.md)).
- Khách vãng lai không phải vai trò, vì không đăng nhập; trên xe thì nhân viên xe thao tác trên App Soát vé.
