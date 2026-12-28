# Trường hợp ngoại lệ và ràng buộc quan trọng

Bản tóm tắt dùng cho báo cáo. Nguồn chuẩn là file dẫn ở từng nhóm; khác nhau thì theo file đó. Các con số là giá trị mặc định.

## 1. Trường hợp ngoại lệ

### Soát vé và mất mạng
Chi tiết: [scan-ticket](../04-functions/scan-ticket.md), [online-offline](../00-architecture/online-offline.md), [offline-sync](../04-functions/offline-sync.md).

| Tình huống | Hệ thống xử lý |
|---|---|
| Server trả lời chậm quá 700 ms | POS tự quyết định theo cách mất mạng, khách không phải chờ |
| Mất mạng giữa ca | POS ghi nhận lượt, có mạng thì gửi bù |
| Gửi lại cùng một lượt nhiều lần | Nhận theo mã lượt, chỉ trừ tiền một lần |
| Khách hết tiền đi lúc mất mạng | Vẫn cho lên; khi đồng bộ thì ghi nợ và chặn tới khi trả |
| Quẹt hai lần trong một chuyến | Màu Vàng, không trừ tiền |
| Chụp màn hình QR gửi người khác | Mã quá 90 giây bị từ chối; dùng trong 90 giây thì trừ vào chủ tài khoản và đánh dấu nghi vấn |
| Một thẻ quẹt trên hai xe gần như cùng lúc | Khóa thẻ, chuyển Quản lý Trung tâm (Vé và khách hàng) xem xét |
| Có người xóa bớt lượt trong máy POS | Server thấy đứt chuỗi, đánh dấu máy nghi vấn, không tự đối soát ca đó |
| Máy POS hỏng trước khi gửi hết | Mất các lượt chưa gửi (**chấp nhận rủi ro**); Quản lý đơn vị đóng ca cưỡng bức để nhân viên mở ca mới trên máy dự phòng; tiền vẫn phải nộp và luôn được Quản lý đơn vị xem lại |

### Tiền
Chi tiết: [đặc tả mục 4, 5](../00-dac-ta-tong-quan.md), [shift-reconciliation](../04-functions/shift-reconciliation.md), [complaint](../04-functions/complaint.md).

| Tình huống | Hệ thống xử lý |
|---|---|
| Cổng thanh toán trả kết quả chậm | Hiện "Đang xử lý", hỏi lại theo mã giao dịch, không cộng hai lần |
| Hai lượt trừ cùng một ví cùng lúc | Xử lý lần lượt, số dư không sai |
| Đang nợ mà nạp tiền | Trừ nợ trước, hết nợ thì tự gỡ chặn |
| Bị trừ tiền sai | Khiếu nại trong 30 ngày; đúng thì ghi giao dịch hoàn, không sửa lượt gốc |
| Tiền nộp ca bị thiếu hoặc thừa | Ca thành "Lệch"; Quản lý đơn vị ghi lý do và xử lý |
| Giá đổi giữa lúc máy mất mạng | Tính theo giá tại thời điểm đi, không theo lúc đồng bộ |

### Xuống xe và thẻ
Chi tiết: [exit-confirm](../04-functions/exit-confirm.md), [card-lifecycle](../04-functions/card-lifecycle.md), [age-verification](../04-functions/age-verification.md).

| Tình huống | Hệ thống xử lý |
|---|---|
| Quên xác nhận xuống xe | Giữ mức đã thu khi lên, không phạt |
| GPS yếu hoặc đã rời trạm | Không hoàn, cho thử lại |
| Bấm xuống xe khi vẫn ngồi trên xe | Vị trí điện thoại không tách khỏi xe thì không hoàn |
| Bấm xuống xe khi POS mất mạng | POS không kêu, app báo "Chưa báo được tới xe"; tiền hoàn vẫn xét như thường |
| Xe mất mạng hoặc không có GPS | Chỉ dùng GPS điện thoại; **chấp nhận rủi ro** |
| Mất thẻ | Khóa thẻ; tiền vẫn còn trong ví |
| Trả thẻ mà số tiền hoàn vượt quỹ ca quầy hoặc hạn mức hoàn tiền mặt | Chặn chi âm quỹ; hoàn tại quầy trong hạn mức (mặc định 200.000đ), phần vượt giữ trong ví của khách |
| Thẻ tự hỏng | Đổi miễn phí, giữ cọc cũ, có nhật ký |
| CCCD mờ, không quét được | Nhân viên xem thẻ thật, ghi lượt miễn vé kèm lý do |
| Ví phụ huynh hết tiền khi con đi một mình | Vẫn cho trẻ lên, ghi nợ phụ huynh |

### Ca và nhân viên
Chi tiết: [timetable-dispatch](../04-functions/timetable-dispatch.md), [device-enrollment](../04-functions/device-enrollment.md), [03-rbac](../03-rbac/README.md).

| Tình huống | Hệ thống xử lý |
|---|---|
| Đăng nhập POS khi chưa được phân ca | Không mở được ca |
| Kết ca khi còn lượt chưa gửi | Không cho kết ca, báo số lượt còn lại |
| Quên bấm kết thúc chuyến | Tự đóng sau 3 giờ |
| Đăng nhập App Soát vé, App Quầy trên máy lạ hoặc máy cá nhân | Máy chờ duyệt, chưa mở ca được tới khi IT đơn vị duyệt |
| Mất máy POS | Thu hồi máy; lượt gửi sau thời điểm thu hồi bị từ chối |
| Xe hỏng giữa ca | Kết ca, mở ca mới trên xe khác; khách chuyển sang xe thay thế ghi `MANUAL_FREE` lý do "Chuyển xe do sự cố", không tính vào sản lượng; xuống xe vẫn được hoàn chênh |
| Nhân viên nghỉ đột xuất | Gợi ý người thay còn rảnh |

### Đơn vị vận tải
Chi tiết: [company-onboarding](../04-functions/company-onboarding.md).

| Tình huống | Hệ thống xử lý |
|---|---|
| Đơn vị bị thu hồi giấy phép hoặc hết hợp đồng | Tạm ngừng: không mở ca mới, ca đang chạy vẫn chạy hết và nộp tiền |
| Xe hết hạn phù hiệu | Không phân ca được cho xe đó |
| Tuyến chuyển sang đơn vị khác | Số liệu cũ vẫn thuộc đơn vị cũ, đơn vị mới chỉ thấy từ ngày nhận |
| Mở bản ghi của đơn vị khác | Báo "Không tìm thấy" |
| Nhân viên chuyển đơn vị khi còn ca chưa đối soát | Chưa cho nghỉ; khóa tài khoản trước |

## 2. Ràng buộc quan trọng

| Nhóm | Ràng buộc |
|---|---|
| **Dữ liệu** | Không sửa, không xóa lượt đi, sổ cái, nhật ký; sai thì ghi bút toán điều chỉnh |
| | Số dư luôn bằng tổng các giao dịch trong sổ cái |
| | Mỗi số điện thoại một tài khoản; mỗi tài khoản một ví và một điện thoại dùng QR |
| **Tiền** | Nạp tối thiểu 10.000đ; tiền là số nguyên |
| | Chỉ server tính giá; app và POS không tự tính |
| **Ca làm** | Mỗi ca một vai trò, một tuyến, một xe; không mở hai ca cùng lúc |
| | Mở ca phải có mạng; kết ca phải gửi hết lượt |
| | Nhập tiền đếm được trước khi thấy số phải nộp |
| **Quyền** | Người nộp, người nhận tiền và người xử lý lệch là ba người khác nhau |
| | Người duyệt khác người soạn; không thao tác trên tài khoản của mình |
| | Đơn vị vận tải chỉ thấy dữ liệu của mình; mỗi tuyến một thời điểm thuộc một đơn vị |
| | Mỗi đơn vị có ít nhất 2 Quản lý đơn vị; luôn còn ít nhất 1 Admin đang hoạt động (một Admin tạo Admin/trao phạm vi Trung tâm có hiệu lực ngay) |
| | Thu ngân tra cứu khách phải có lý do và được ghi nhật ký |
| **Hiệu năng** | Soát vé dưới 1 giây mỗi khách |
| **Mất mạng** | POS giữ tối đa 50.000 lượt chưa gửi |
| | Lượt chưa gửi hoặc danh sách chặn cũ quá 24 giờ thì không mở ca mới |
| **Bảo mật** | Không lưu số CCCD thô; ảnh CCCD (eKYC, hồ sơ ưu đãi) chỉ người duyệt xem được; không ai xem được mật khẩu |
| **Công nghệ** | Chỉ Android; thanh toán, định danh, OTP giả lập |

## 3. Rủi ro chấp nhận

- Khách hết tiền vẫn đi được khi xe mất mạng, sau đó mới bị ghi nợ.
- Việc tách dữ liệu giữa các đơn vị do code và kiểm thử bảo đảm, database không tự chặn đọc chéo.
- Thẻ NFC chưa đăng ký vẫn đi được khi xe mất mạng, hệ thống ghi thất thu.
- Danh sách chặn trên máy đang mất mạng có thể cũ, nên thẻ vừa khóa vẫn có thể quẹt được.
- Ảnh chụp CCCD của người khác vẫn quét được, vì mã QR trên CCCD không có chữ ký.
- Khi xe mất mạng hoặc không có GPS, khách bấm "Đã xuống xe" lúc xe dừng lâu ở trạm có thể được hoàn tiền sai; mất tối đa phần chênh của một lượt.

Lý do chung: các trường hợp này hiếm, thiệt hại mỗi lần nhỏ; chặn hoàn toàn sẽ làm khách chờ lâu hoặc phải thêm thiết bị.
