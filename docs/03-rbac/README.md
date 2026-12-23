# RBAC

Trạng thái: vai trò và ma trận đã chốt lại (2026-12-22, thêm IT đơn vị; bỏ quyền xem lịch chạy và lượt nghi vấn của Quản lý đơn vị), thay bản 2026-12-16.

Nguồn chuẩn về vai trò và lý do: [../00-dac-ta-tong-quan.md – mục 3, 8.17, 8.22](../00-dac-ta-tong-quan.md). File này là nguồn chuẩn của ma trận quyền.

## Vai trò
| Mã | Tên | Phạm vi dữ liệu | Giao diện |
|---|---|---|---|
| `PASSENGER` | Khách hàng | Của mình và thẻ mình quản lý hộ | App Hành khách |
| `CREW` | Nhân viên xe (tài xế, tiếp viên) | Ca, đơn nghỉ của mình | App Soát vé; App Nhân viên |
| `CASHIER` | Thu ngân | Ca quầy của mình; ca chờ bàn giao của đơn vị; đơn nghỉ của mình | App Quầy; App Nhân viên |
| `MANAGER` + `COMPANY` | Quản lý đơn vị | Đơn vị vận tải của mình (`company_id`) | Web Admin |
| `MANAGER` + `CENTER` | Quản lý Trung tâm | Toàn hệ thống | Web Admin |
| `IT` | IT đơn vị | Đơn vị vận tải của mình (`company_id`) | Web Admin |
| `ADMIN` | Admin | Toàn hệ thống | Web Admin |

Đổi tên từ bản cũ: `INSPECTOR` → `CREW`, `COUNTER` → `CASHIER` (loại thiết bị `COUNTER` giữ nguyên), `OPERATOR` và `SUPER_ADMIN` → `MANAGER` / `ADMIN`.

## Ma trận
| Hành động | PASSENGER | CREW | CASHIER | IT đơn vị | MANAGER đơn vị | MANAGER Trung tâm | ADMIN |
|---|---|---|---|---|---|---|---|
| Xem tuyến, trạm, giá vé, độ đông, tìm địa điểm, gợi ý tuyến (không cần đăng nhập) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Xem ví, lịch sử, QR động của mình | ✓ | | | | | | |
| Nạp tiền, mua vé online | ✓ | | | | | | |
| Quản lý thẻ người thân, mã QR in của con | ✓ | | | | | | |
| Mở/kết ca soát vé, quét QR/NFC/CCCD | | ✓ | | | | | |
| Bán vé lẻ, lượt thủ công miễn vé | | ✓ | | | | | |
| Xem ca, chuyến, lương tạm tính; gửi đơn xin nghỉ của mình | | ✓ | ✓ | | | | |
| Duyệt đơn xin nghỉ | | | | | ✓ | xem | |
| Bán thẻ, nạp tiền tại quầy, khóa thẻ mất | | | ✓ | | | | |
| Tra cứu khách có ngữ cảnh (xem "Quy tắc") | | | ✓ | | | ✓ | |
| Xem đầy đủ số điện thoại của khách khi xử lý nghiệp vụ | | | ✓ | | | ✓ | |
| Nhận bàn giao tiền ca (cùng đơn vị, không phải ca của mình) | | | ✓ | | ✓ (dự phòng) | | |
| Tiếp nhận hồ sơ ưu đãi | ✓ (nộp) | | ✓ | | | | |
| Gửi khiếu nại trừ tiền sai | ✓ | | ✓ (gửi hộ) | | | | |
| Tài khoản `CREW`, `CASHIER`; thiết bị (POS, đầu đọc cửa ra, máy quầy), gồm duyệt máy mới | | | | ✓ | xem; khóa, thu hồi, duyệt máy mới khi khẩn cấp | xem | |
| Gửi yêu cầu hỗ trợ kỹ thuật | | ✓ | ✓ | | ✓ | | |
| Xử lý yêu cầu hỗ trợ kỹ thuật | | | | ✓ | xem | | |
| Sinh ca, phân ca tuần, điều độ trong ngày, đơn giá lương | | | | | ✓ | xem | |
| Lập hồ sơ, hợp đồng, tạm ngừng, chấm dứt đơn vị vận tải | | | | | | ✓ | duyệt |
| Danh sách xe, phù hiệu của đơn vị | | | | xem | ✓ | xem | |
| Xử lý ca lệch tiền, đóng ca cưỡng bức khi POS hỏng/mất | | | | | ✓ | xem | |
| Lịch chạy, ngưỡng phân ca | | | | | | ✓ | |
| Duyệt hồ sơ ưu đãi, Blacklist, nợ, khiếu nại | | | | | | ✓ | |
| Xem xét lượt và máy POS nghi vấn | | | | | | ✓ | |
| Soạn thay đổi bảng giá, chính sách, tuyến | | | | | | ✓ | |
| Tắt khẩn cấp cách xác nhận xuống | | | | | | ✓ | |
| Duyệt thay đổi, hoàn tiền vượt ngưỡng | | | | | | | ✓ |
| Tài khoản `MANAGER`, `IT`, `ADMIN` (tạo `ADMIN`, Quản lý Trung tâm cần Admin thứ hai xác nhận) | | | | | | | ✓ |
| Xem và đăng xuất từ xa phiên `CREW`, `CASHIER` | | | | ✓ | | | |
| Xem và đăng xuất từ xa phiên `MANAGER`, `IT`, `ADMIN` | | | | | | | ✓ |
| Báo cáo, dashboard | | | | | đơn vị mình | ✓ | ✓ |
| Sửa hoặc xóa lượt khách đã ghi | | | | | | | |

## Quy tắc
- Kiểm tra quyền **bắt buộc ở server** (vai trò, phạm vi, `company_id` lấy từ phiên); app chỉ ẩn chức năng. Mọi truy vấn của `CREW`, `CASHIER`, `IT`, `MANAGER` đơn vị phải lọc theo `company_id`, trừ tra cứu thẻ và khách ở quầy (ví dùng chung toàn hệ thống).
- **Kiêm vai trò:** chỉ `CREW` + `CASHIER`; server chặn tổ hợp nhân viên khác khi gán vai trò. Nhân viên đi xe buýt với tư cách khách thì dùng phần `PASSENGER` của cùng tài khoản, trên App Hành khách.
- **Mỗi ca gắn đúng một vai trò**; không mở hai ca cùng lúc. App Soát vé chỉ mở ca `CREW` trên máy POS đã đăng ký, App Quầy chỉ mở ca `CASHIER` trên máy quầy đã đăng ký. Server kiểm quyền từng API nghiệp vụ theo vai trò của ca đang mở.
- **Không tự kiểm soát mình:** người nộp tiền, người nhận tiền và người xử lý lệch của một ca là ba người khác nhau; người duyệt hồ sơ khác người tiếp nhận; người duyệt thay đổi khác người soạn; người xác nhận tài khoản Admin, Quản lý Trung tâm khác người tạo. Hệ thống lưu cả người đề xuất và người duyệt.
- **Không thao tác trên tài khoản của mình** (chốt 2026-12-22): server từ chối khi người thực hiện bằng vai trò nhân viên cũng là chủ hoặc người quản lý hộ của ví, thẻ, hồ sơ, khiếu nại, hoặc là người chạy ca đó. Việc cá nhân thì dùng App Hành khách.
- **Mỗi đơn vị vận tải có ít nhất 2 Quản lý đơn vị** (chốt 2026-12-22): người nhận tiền ca thay quầy không được xử lý lệch của ca đó, quản lý kia xử lý. Khóa khẩn cấp làm còn dưới 2 người thì vẫn khóa được, Admin được nhắc bổ sung; ca lệch chờ tới khi có người.
- **Nhân viên chuyển đơn vị** (chốt 2026-12-22): IT đơn vị cũ cho nghỉ việc, IT đơn vị mới thêm lại theo số điện thoại với vai trò mới. Ví và thẻ cá nhân giữ nguyên.
  - Chỉ cho nghỉ khi không còn ca đang mở, mọi ca đã đối soát xong (lệch thì đã xử lý) và không còn phiên trên POS, máy quầy. Còn vướng thì IT khóa tài khoản trước, cho nghỉ sau.
  - Cho nghỉ thì server đăng xuất mọi phiên còn lại, gỡ vai trò nhân viên, `company_id` và ca sắp tới. Đơn vị mới chỉ thêm được sau bước này; trước đó chỉ được báo "số này đang thuộc đơn vị khác".
- **Tra cứu khách có ngữ cảnh** (chốt 2026-12-22, thay cho tra cứu tự do):
  - Thu ngân tìm bằng chạm thẻ, QR trên app của khách, CCCD hoặc mã khiếu nại. Khách không có thứ nào trong đó (mất thẻ, thẻ hỏng) thì tìm bằng số điện thoại kèm OTP gửi tới số đó.
  - Bắt buộc chọn lý do: nạp tiền, làm hoặc đổi thẻ, báo mất, trả thẻ, hồ sơ ưu đãi, khiếu nại. Lịch sử chuyến chỉ mở với lý do khiếu nại.
  - Thu ngân thấy: tên rút gọn, số điện thoại đầy đủ, số dư, nợ, trạng thái thẻ, vé kỳ, ưu đãi. Nạp tiền theo số điện thoại không cần OTP, nhưng chỉ hiện tên rút gọn.
  - Mỗi lần tra cứu ghi nhật ký: ai, lúc nào, khách nào, lý do.
- **Chống rò dữ liệu giữa các đơn vị** (chốt 2026-12-22): mở bằng mã một bản ghi của đơn vị khác thì trả "Không tìm thấy" (404), không báo thiếu quyền; file Excel, ảnh giấy tờ, thông báo lọc như màn hình; tuyến đổi đơn vị thì số liệu cũ vẫn thuộc đơn vị cũ ([company-onboarding](../04-functions/company-onboarding.md)).
- **Số điện thoại khách** che ở server, kể cả trong file Excel; xem đủ được chỉ có Thu ngân (của khách đang tra cứu có lý do) và Quản lý Trung tâm (mở từng số khi xử lý hồ sơ, khiếu nại, lượt nghi vấn), đều có nhật ký.
- **Thẻ quản lý hộ:** người thân được xem số dư, lịch sử, nạp tiền, báo mất; không được trả thẻ lấy tiền hay đổi chủ thẻ.
- **Dữ liệu không sửa, không xóa:** lượt đã đi, sổ cái, nhật ký. Sai thì ghi bút toán điều chỉnh có mã tham chiếu và lý do.
- **Độ đông** cho khách chưa đăng nhập là số ước tính theo tuyến, chuyến, không gắn với cá nhân.
- Đổi bảng giá, chính sách, tuyến: Quản lý Trung tâm soạn, Admin duyệt ([change-approval](../04-functions/change-approval.md)).
- **IT đơn vị:** chỉ gán được `CREW`, `CASHIER`, không tự cấp quyền quản lý; không thấy số tiền, lương, lượt khách; không đặt, không thấy mật khẩu. Đổi số điện thoại của nhân viên phải có Quản lý đơn vị xác nhận, vì link đặt lại mật khẩu gửi tới số đó.
- Luôn có ít nhất 2 tài khoản `ADMIN` đang hoạt động; không tự khóa hay tự đổi vai trò của mình.

## File con

- [duoc-lam-khong-duoc-lam.md](duoc-lam-khong-duoc-lam.md): được làm và không được làm theo từng vai trò (dùng cho báo cáo).
