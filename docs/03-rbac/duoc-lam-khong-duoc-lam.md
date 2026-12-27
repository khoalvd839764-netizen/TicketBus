# Mỗi vai trò được làm gì và không được làm gì?

Bản trình bày theo từng vai trò, dùng cho báo cáo. Nguồn chuẩn khi code và test: ma trận và quy tắc ở [README](README.md); hai nơi khác nhau thì theo README.

| Vai trò | Được làm | Không được làm |
|---|---|---|
| **Khách vãng lai** (chưa đăng nhập) | Xem tuyến, trạm, giá vé, độ đông ước tính; tìm địa điểm, gợi ý tuyến; mua vé lẻ tiền mặt; từ 60 tuổi quét CCCD đi miễn phí | Có ví, mã QR động, thẻ NFC cá nhân; khiếu nại trên app |
| **Khách hàng** | Nạp tiền, mua vé kỳ, đi xe bằng QR hoặc thẻ; quản lý thẻ người thân (xem số dư, lịch sử, nạp tiền, báo mất), mã QR của con; nộp hồ sơ ưu đãi; xem lịch sử, khiếu nại | Xem ví, lịch sử của người khác; trả thẻ quản lý hộ để lấy tiền; tự gắn ưu đãi HSSV khi chưa duyệt; sửa, xóa lượt đã đi |
| **Nhân viên xe** | Mở, kết ca được phân; soát vé cả khi mất mạng; thấy kết quả hợp lệ, đang nợ, cảnh báo khi quét; bán vé lẻ; ghi lượt miễn vé có lý do; xem lịch, lương tạm tính; xin nghỉ; báo lỗi | Tự chọn tuyến, xe; sửa giá; xem số dư của khách; sửa, xóa lượt đã ghi; nạp tiền, bán thẻ |
| **Thu ngân** | Làm, đổi, trả, khóa thẻ; nạp tiền mặt; tra cứu khách theo thẻ, QR, CCCD, mã khiếu nại, có lý do và nhật ký; xem đủ số điện thoại của khách đang phục vụ; nhận hồ sơ, khiếu nại hộ; nhận tiền ca xe cùng đơn vị | Hoàn tiền khiếu nại; duyệt hồ sơ ưu đãi; xuất danh sách khách; xem lịch sử đi lại khi không có khiếu nại; nhận tiền ca của chính mình; thấy số phải nộp trước khi nhập số đếm được |
| **IT đơn vị** | Tạo, sửa, khóa, cho nghỉ việc nhân viên xe và thu ngân; duyệt máy mới, quản lý thiết bị; đăng xuất phiên từ xa; xử lý và ghi nhận hộ yêu cầu hỗ trợ cho nhân viên đơn vị | Phân ca; xem tiền, lương, giờ làm tuần, lượt khách; đặt hoặc xem mật khẩu; tự cấp quyền quản lý; tự đổi số điện thoại nhân viên khi Quản lý đơn vị chưa xác nhận; ghi yêu cầu hỗ trợ cho chính mình |
| **Quản lý đơn vị** | Quản lý danh sách xe; phân ca, điều độ, duyệt đơn nghỉ, đơn giá lương; xử lý tiền lệch; nhận tiền ca khi quầy vắng; khóa tài khoản, thu hồi máy, duyệt máy mới khi khẩn cấp; báo cáo của đơn vị | Xem dữ liệu đơn vị khác; đặt giá, sửa tuyến, lịch chạy; tạo tài khoản, mở khóa; xử lý tiền lệch của ca do chính mình nhận tiền; xử lý khiếu nại |
| **Quản lý Trung tâm, Khai thác** | Soạn tuyến, giá, chính sách; lập hồ sơ, hợp đồng đơn vị vận tải, tạm ngừng khi vi phạm; đặt lịch chạy; nhập tài khoản nhận tiền; tắt khẩn cấp cách xác nhận xuống; SOS, tổng quan, báo cáo | Xử lý khiếu nại, hoàn tiền, nợ, thẻ, hồ sơ ưu đãi, lượt nghi vấn; xem đủ số điện thoại khách; tự duyệt thay đổi mình soạn; phân ca thay đơn vị |
| **Quản lý Trung tâm, Vé và khách hàng** | Duyệt hồ sơ ưu đãi; xử lý khiếu nại, nợ, thẻ bị chặn, lượt và máy nghi vấn; xem đủ số điện thoại khách khi xử lý nghiệp vụ, có nhật ký; SOS, tổng quan, báo cáo | Soạn tuyến, giá, chính sách; hợp đồng đơn vị, lịch chạy, tài khoản nhận tiền; hoàn tiền vượt ngưỡng khi Admin chưa duyệt; xử lý tiền lệch thay đơn vị |
| **Admin** | Duyệt tuyến, giá, chính sách, đơn vị vận tải mới, hoàn tiền vượt ngưỡng; quản lý tài khoản quản lý, IT, Admin; đăng xuất phiên cấp quản lý; xem báo cáo, nhật ký | Soạn giá; một mình tạo Admin hoặc trao phạm vi Trung tâm; tự duyệt thao tác nhạy cảm của mình; tự khóa, tự đổi vai trò của mình |

## Quy tắc chung

- **Dữ liệu bất biến:** không ai sửa hay xóa lượt đã đi, sổ cái, nhật ký. Sai thì ghi bút toán điều chỉnh hoặc hoàn tiền, có mã tham chiếu và lý do.
- **Không tự thao tác:** không dùng quyền nhân viên trên ví, thẻ, khiếu nại hoặc ca của chính mình.
- **Kiểm soát chéo tiền ca:** người nộp, người nhận và người xử lý lệch là ba người khác nhau; mỗi đơn vị có ít nhất 2 Quản lý đơn vị.
- **Tạo Admin, trao phạm vi Trung tâm:** cần Admin thứ hai xác nhận, lưu cả người đề xuất và người duyệt.
- **Chuyển đơn vị:** bên cũ chỉ cho nghỉ khi đã chốt ca, bàn giao đủ tiền và đăng xuất khỏi máy; bên mới mới cấp lại quyền.
- **Che số điện thoại khách:** mặc định chỉ hiện 3 số cuối; chỉ Thu ngân (khách đang phục vụ) và Quản lý Trung tâm phạm vi Vé và khách hàng xem đủ, có nhật ký.

## Kiểm ở đâu

Server kiểm quyền ở mỗi yêu cầu. App và web chỉ ẩn nút cho dễ dùng, không thay cho việc kiểm ở server.
