# Xác minh người cao tuổi và trẻ em (`age-verification`)

Tính năng: F9, F10 · Gói: P05, P07, P08 · Trạng thái: đặc tả đã viết (2026-12-22).

Quyết định: [đặc tả 8.21](../00-dac-ta-tong-quan.md). Mức giá từng nhóm: [đặc tả mục 5](../00-dac-ta-tong-quan.md). Giá các nhóm này cố định khi lên xe nên **không cần xác nhận xuống** ([exit-confirm](exit-confirm.md)).

| Nhóm | Cách xác minh | `method` |
|---|---|---|
| Từ 60 tuổi | Quét QR trên CCCD | `CCCD` |
| Dưới 6 tuổi | Nhân viên xe nhìn và bấm lượt thủ công | `MANUAL_FREE` |
| Từ 6 đến dưới 16, đi với người lớn | Quét QR của phụ huynh, nhân viên xe chọn thêm số trẻ | `COMPANION` |
| Từ 6 đến dưới 16, đi một mình | Mã QR in do phụ huynh tạo | `CHILD_QR` |

## Cấu hình
Quản lý Trung tâm soạn, Admin duyệt ([change-approval](change-approval.md)), có ngày hiệu lực. Bảng trên và các số trong file này là giá trị mặc định.

| Tham số | Mặc định |
|---|---|
| Tuổi miễn vé trẻ nhỏ | dưới 6 |
| Tuổi trẻ em | dưới 16 |
| Tuổi người cao tuổi | từ 60 |
| Giá từng nhóm: miễn phí, đồng giá hoặc giảm % | trẻ nhỏ và cao tuổi miễn phí; trẻ em đồng giá |
| Mã QR in cho trẻ | bật |
| Số lượt mỗi ngày của mã QR in | 4 |
| Ví phụ huynh thiếu tiền | vẫn cho trẻ lên, ghi nợ (đổi được thành từ chối) |

- Nhóm trẻ em đặt **miễn phí**: nhân viên xe nhìn và bấm lượt thủ công như trẻ nhỏ, không cần mã QR in hay thêm trẻ vào lượt phụ huynh; mã đã in vẫn quét được, 0đ.
- POS tải cấu hình khi mở ca, nên chạy đúng cả khi offline.

## Người cao tuổi
1. Nhân viên xe quét QR trên CCCD (nhận cả mặt trước và mặt sau, vì vị trí QR khác nhau theo mẫu thẻ) → POS tính tuổi.
2. Đủ tuổi → Xanh "CAO TUỔI" kèm số tuổi, ghi lượt ngay, không có bước bấm xác nhận.
3. Chạy được khi offline, không cần tài khoản; chỉ lưu mã băm số CCCD và năm sinh.
- Rủi ro chấp nhận: QR trên CCCD là chữ thường, không có chữ ký, nên ảnh chụp CCCD của người khác vẫn quét được. Giảm thiểu bằng mục "Chống khai khống" và tuổi hiện to trên màn Xanh.
- Quên CCCD: xem giấy tờ trên VNeID rồi ghi lượt thủ công, lý do "Người cao tuổi, xem VNeID".
- Nếu chính sách đổi sang đồng giá: người có tài khoản bị trừ ví như thường; người chỉ quét CCCD thì trả tiền mặt theo giá ưu đãi, ghi như vé lẻ. **Không trừ ví bằng CCCD**, vì QR cố định, ai có ảnh chụp cũng dùng được.

## Trẻ đi với người lớn
Sau khi QR phụ huynh Xanh, nhân viên xe bấm "Thêm trẻ em", chọn số trẻ (tối đa 4) → mỗi trẻ một `ScanLogs` trỏ về lượt của phụ huynh, trừ ví phụ huynh theo giá trẻ em. Thiếu tiền (online) → không thêm được, trả tiền mặt.

## Trẻ đi một mình: mã QR in
1. Phụ huynh vào App Hành khách, thêm con (tên gọi, ngày sinh) → server tạo `ChildPasses` và mã QR có chữ ký server (mã vé trẻ, phiên bản, ngày hết hạn = sinh nhật 16 tuổi). QR không chứa tên hay ngày sinh.
2. Phụ huynh in hoặc lưu ảnh, để trong bao thẻ học sinh.
3. POS kiểm chữ ký và blacklist (được cả khi offline) → Xanh, hiện to chữ "TRẺ EM" để nhân viên xe nhìn đúng người → trừ ví phụ huynh.
4. Phụ huynh nhận thông báo mỗi lượt (lượt offline: sau khi đồng bộ); khóa hoặc đổi mã ngay trên app, mã cũ vào blacklist.

Mã cố định nên chụp lại dùng được. Giới hạn thiệt hại: tối đa 4 lượt mỗi ngày (chỉnh được), giá thấp, khóa được ngay.

## Chống khai khống
Đơn vị vận tải được trả tiền theo lượt, nên server đánh dấu nghi vấn cho Quản lý Trung tâm khi:
- Cùng mã băm CCCD hoặc cùng mã trẻ em xuất hiện trên hai xe gần như cùng lúc.
- Tỷ lệ lượt thủ công hoặc lượt CCCD của một ca cao bất thường so với tuyến.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| CCCD chưa đủ tuổi theo cấu hình | Đỏ "Dùng thẻ, QR hoặc mua vé lẻ" |
| QR CCCD mờ, không đọc được | Nhân viên xe xem thẻ thật, ghi lượt thủ công kèm lý do |
| Ví phụ huynh thiếu tiền khi trẻ đi một mình | Theo cấu hình; mặc định vẫn cho lên, ghi nợ vào ví phụ huynh, để không bỏ trẻ lại trạm; mã trẻ em không bị chặn vì nợ |
| Vượt số lượt trong ngày | Online: Đỏ "Hết lượt hôm nay". Offline: vẫn ghi nhận; phần vượt không trừ phụ huynh, đánh dấu nghi vấn |
| Trẻ đủ 16 tuổi | Mã hết hạn; app nhắc trước 30 ngày để tạo tài khoản riêng |

## Tiêu chí nghiệm thu
- Tắt mạng: CCCD đủ tuổi và mã QR trẻ em vẫn Xanh.
- Đổi giá nhóm trẻ em sang miễn phí: từ ngày hiệu lực, lượt trẻ em ghi 0đ mà không phải cập nhật app.
- Quét CCCD đủ tuổi → Xanh và ghi lượt ngay, không cần bấm thêm.
- Khóa mã trẻ em: POS online báo Đỏ ngay; POS offline báo Đỏ sau lần tải blacklist kế tiếp.
