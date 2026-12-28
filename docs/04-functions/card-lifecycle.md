# Vòng đời thẻ NFC ở quầy (`card-lifecycle`)

Tính năng: F10 · Gói: P04, P09 · Trạng thái: đặc tả đã viết (2026-12-20); thêm đổi thẻ lỗi, gợi ý nạp, tra cứu theo chuyến, phiếu hướng dẫn (2026-12-21).

Quy tắc thẻ (bắt buộc đăng ký, cọc, trả thẻ, báo mất): [đặc tả mục 5](../00-dac-ta-tong-quan.md). Quyền máy quầy: [đặc tả 8.6](../00-dac-ta-tong-quan.md). Thẻ chỉ là mã định danh, không ghi dữ liệu xuống chip: [online-offline.md – Thẻ NFC](../00-architecture/online-offline.md).

## Điều kiện chung
- Ca `CASHIER` đang mở trên máy quầy đã đăng ký; mọi thao tác dưới đây cần online.
- Thu ngân chọn lý do phục vụ trước khi tìm khách; không thao tác trên tài khoản của chính mình ([03-rbac](../03-rbac/README.md)).
- Một mã OTP dùng đúng một lần cho mỗi thao tác, đúng mục đích (phát thẻ, báo mất, đổi thẻ lỗi, tra cứu); thao tác hỏng thì mã còn dùng được. Báo mất rồi làm lại thẻ bằng cùng mã báo mất là hợp lệ.
- **Mất SIM (không nhận được OTP):** quầy báo mất bằng số CCCD trên thẻ gốc, chỉ khi tài khoản đã gắn CCCD và số khớp; làm lại thẻ vẫn cần OTP.
- App Quầy chỉ đọc mã thẻ; mọi thao tác gửi server kèm mã thao tác (idempotency key), gửi lại không ghi sổ hai lần.

## Phát hành thẻ
Chỉ phát khi khách yêu cầu; người cao tuổi và trẻ em không cần thẻ ([đặc tả 8.21](../00-dac-ta-tong-quan.md)).
1. Nhập số điện thoại → server gửi OTP (mock) → xác nhận. Số đã có tài khoản thì gắn vào tài khoản đó; chưa có thì tạo `Users` chỉ có số điện thoại.
2. Người cao tuổi: quét QR CCCD + xem CCCD gốc → gắn ưu đãi vào tài khoản ([concession-application](concession-application.md)).
3. Thu cọc (mặc định 20.000đ) và tiền nạp ban đầu (nếu có, tối thiểu 10.000đ) bằng tiền mặt.
4. Áp thẻ mới → app đọc mã thẻ → server tạo `PhysicalCards` (`ACTIVE`) gắn mã thẻ với tài khoản, ghi sổ `CARD_DEPOSIT` và `CASH_TOPUP` theo ca. POS quẹt được ngay sau khi tải phần thay đổi (thẻ mới không cần có trong danh sách nào; mã thẻ lạ khi offline vẫn được ghi nhận).
5. Thẻ có thể gán người quản lý hộ (`managed_by_user_id`): người thân nạp tiền, xem lịch sử, nhận thông báo qua App Hành khách.

## Nạp tiền tại quầy
- Áp thẻ hoặc nhập số điện thoại (không cần OTP, chỉ hiện tên rút gọn để xác nhận) → ghi `CASH_TOPUP` vào ví tài khoản; tối thiểu 10.000đ. Đang nợ thì trừ nợ trước, hết nợ thì gỡ blacklist.
- Gợi ý số tiền (2026-12-21): hiện tuyến khách hay đi và số dư tối thiểu khi lên (tuyến theo số trạm: bậc cao nhất đã áp ưu đãi của tài khoản, [đặc tả mục 5](../00-dac-ta-tong-quan.md)); số dư dưới mức đó thì cảnh báo; mệnh giá nhanh bắt đầu từ mức tối thiểu; đang nợ thì gợi ý nợ + mức tối thiểu.
- Nạp online qua App Hành khách cũng vào cùng ví; có hiệu lực ngay, không cần áp thẻ.

## Tra cứu
- Cách tìm khách, lý do bắt buộc và phần được xem: [03-rbac](../03-rbac/README.md) mục "Tra cứu khách có ngữ cảnh". Khi tìm bằng QR động (`qr`), server dùng lại `verify_dynamic_qr` và kiểm thu hồi chứng chỉ như POS (`QR_INVALID`, `QR_EXPIRED`, `DEVICE_CERT_REVOKED`), **không** tạo lượt đi/giao dịch, không lưu chuỗi QR thô trong nhật ký. Tìm được thì hiện số dư, nợ, vé kỳ, ưu đãi + hạn, trạng thái; 20 lượt gần nhất chỉ hiện khi lý do là khiếu nại.
- Lượt hiển thị theo chuyến, ghép lượt lên và xuống như App Hành khách ([đặc tả mục 4](../00-dac-ta-tong-quan.md)); chi tiết có 2 mốc và bút toán. Từ đây gửi khiếu nại hộ ([complaint](complaint.md)).
- Quầy **không** hoàn tiền hay sửa lượt tại chỗ, kể cả khách quên xác nhận xuống; mọi điều chỉnh đi qua khiếu nại, Quản lý Trung tâm (Vé và khách hàng) duyệt.

## Báo mất / khóa thẻ
1. Khách báo qua App Hành khách hoặc tại quầy (xác nhận OTP số điện thoại).
2. Server đổi thẻ sang `LOCKED`, ghi thời điểm khóa, đưa vào blacklist (đẩy ưu tiên xuống POS).
3. Làm thẻ mới tại quầy: thu cọc mới (cọc thẻ mất không hoàn), số dư sổ cái chuyển sang thẻ mới, giữ ưu đãi và vé kỳ.
4. Lượt offline của thẻ cũ đồng bộ về sau: trước thời điểm khóa thì tính cho khách (trừ thẻ mới hoặc ghi nợ); sau thời điểm khóa thì ghi thất thu hệ thống, không tính khách.

## Đổi thẻ lỗi (2026-12-21)
Thẻ tự hỏng (chip không đọc được), không do khách:
1. Tìm khách theo số điện thoại (thẻ hỏng không áp được) → xác nhận OTP → chọn thẻ cũ.
2. Chọn lý do "Lỗi thẻ (không do khách)", ghi chú bắt buộc → áp thẻ mới.
3. Miễn phí, giữ nguyên cọc cũ (`deposit_amount` chuyển sang thẻ mới), không thu chi tiền mặt. Thẻ cũ sang `RETURNED`, vào blacklist lý do `REPLACED`. Số dư, ưu đãi, vé kỳ thuộc tài khoản nên không đổi.
4. Ghi audit log (người làm, thẻ cũ/mới, ghi chú) để Quản lý Trung tâm (Vé và khách hàng) kiểm tra; đây là chỗ nhân viên có thể lạm dụng để tránh thu cọc.
- Thẻ hỏng do khách (nứt, cong) → không dùng luồng này: làm thẻ mới có thu cọc như báo mất.

## Phiếu hướng dẫn (2026-12-21)
- In kèm biên lai phát hành, làm thẻ mới, đổi thẻ (mặc định bật, bỏ chọn được): chạm thẻ ở cửa lên; tuyến theo số trạm thì chạm đầu đọc cửa sau khi xuống (xe có đầu đọc) để được hoàn; số dư tối thiểu khi lên; đang nợ thì không lên được; cách báo mất thẻ.

## Trả thẻ
Chỉ chủ thẻ được trả; người quản lý hộ không trả thẻ lấy tiền được.
1. Áp thẻ → server tính: hoàn cọc (nếu thẻ còn đọc/ghi được) + số dư sổ cái − nợ. Chờ đồng bộ lượt offline còn treo: nếu có POS chưa đồng bộ lượt của thẻ trong 24 giờ qua thì vẫn trả, phần chênh về sau ghi nợ vào tài khoản.
2. Số tiền quầy chi = số nhỏ nhất giữa tổng được hoàn, hạn mức hoàn tiền mặt (mặc định 200.000đ, chỉnh được) và quỹ hiện có của ca; `cash_collected` không được âm. Ưu tiên cọc trước, rồi tới số dư. Ghi `DEPOSIT_REFUND`, `CARD_RETURN_REFUND` đúng số đã chi; thẻ sang `RETURNED`, đưa vào blacklist.
   - **Phần chưa chi vẫn nằm trong ví** của khách, dùng tiếp bằng QR hoặc thẻ khác. Màn quầy phải nói rõ số chi, số còn lại và khách đồng ý rồi mới trả thẻ.
   - Khách muốn nhận nốt tiền thì Trung tâm chi trả ngoài hệ thống; chưa có chức năng này trong bản hiện tại (hướng phát triển).
   - Quỹ không đủ trả cả tiền cọc thì chưa nhận thẻ, hẹn khách quay lại.
3. Thẻ hỏng do khách: không hoàn cọc, vẫn hoàn số dư.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Mã thẻ đã gắn tài khoản khác | Từ chối phát hành, báo nhân viên quầy |
| Gửi lại thao tác do mạng chập | Cùng mã thao tác, server không thu tiền lần hai |
| Số tiền hoàn khi trả thẻ vượt quỹ ca hoặc hạn mức | Chi phần trong mức, phần còn lại giữ trong ví (mục "Trả thẻ") |
| Mất mạng ở quầy | Khóa mọi thao tác dính tới tiền, chỉ hiện thông báo |

## Tiêu chí nghiệm thu (khi có code)
- Phát hành thẻ, nạp tiền: sổ cái có đúng bút toán, POS quẹt được ngay.
- Báo mất: POS online báo Đỏ ngay; thẻ mới có đúng số dư.
- Trả thẻ: tiền mặt chi ra khớp bút toán, ca quầy đối soát đúng.
- Đổi thẻ lỗi: không có bút toán tiền, thẻ cũ bị POS báo Đỏ, thẻ mới quẹt được ngay, có audit log.
