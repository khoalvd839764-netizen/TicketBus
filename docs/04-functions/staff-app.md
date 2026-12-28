# App Nhân viên: ca, chuyến, lương, xin nghỉ (`staff-app`)

Tính năng: F5 (mở rộng) · Gói: P13, P10 · Trạng thái: đặc tả đã viết (2026-12-22).

Quyết định: [đặc tả 8.18](../00-dac-ta-tong-quan.md). Dùng cho `CREW` và `CASHIER`, trên điện thoại cá nhân, cần mạng (lịch đã tải vẫn xem được khi mất mạng). App không có chức năng soát vé, bán vé hay thu tiền.

## Màn hình
- **Lịch làm việc:** ca hôm nay và trong tuần (giờ, tuyến, xe hoặc quầy, nhiệm vụ, người đi cùng); thông báo ca mới, ca bị đổi, kết quả đơn nghỉ, [thay đổi tuyến và giá](change-approval.md) (hiện khi mở app, không có thông báo đẩy).
- **Chuyến & lương:** chuyến đã chạy so với dự kiến ([timetable-dispatch mục 6](timetable-dispatch.md)); lương tạm tính theo tháng, liệt kê từng ca, số chuyến hoặc số giờ, đơn giá, thành tiền; luôn ghi "Tạm tính, số chính thức theo bảng lương của đơn vị".
- **Xin nghỉ:** gửi đơn, xem trạng thái, rút đơn khi chưa duyệt.
- **Tài khoản & Báo lỗi:** gửi và theo dõi yêu cầu hỗ trợ cho IT đơn vị ([support-ticket](support-ticket.md)); đổi mật khẩu, đăng xuất.

## Luồng xin nghỉ
1. Nhân viên chọn ngày hoặc khoảng ngày, loại nghỉ (phép, ốm, việc riêng), ghi lý do, có thể đính kèm ảnh minh chứng (chụp hoặc chọn từ thư viện, tự thu nhỏ cạnh dài 1600 px JPEG trước khi gửi; `images_base64`, tối đa 5 ảnh JPEG/PNG/WebP, kiểm magic bytes, tối đa 5 MB/ảnh) → `StaffAbsences` `PENDING`. App hiện các ca bị ảnh hưởng trước khi gửi. Ảnh chỉ người gửi và quản lý có quyền xem đơn tải được (`GET /api/v1/staff/absences/{id}/attachments/{att_id}`, `GET /api/v1/admin/absences/{id}/attachments/{att_id}`).
2. Quản lý đơn vị nhận thông báo trên Web Admin, xem đơn, ca bị ảnh hưởng và gợi ý người thay ([timetable-dispatch mục 5](timetable-dispatch.md)).
3. Duyệt → `APPROVED`: ca bị ảnh hưởng thành "Cần người thay". Từ chối → `REJECTED`, bắt buộc ghi lý do.
4. Báo kết quả cho người gửi; người thay nhận thông báo ca mới.

**Quy tắc:**
- Chưa được duyệt thì ca vẫn của người gửi.
- Gửi trước ca đầu tiên bị ảnh hưởng ít nhất 24 giờ (`OpsSettings`, chỉnh được). Nghỉ ốm gửi lúc nào cũng được, dưới 24 giờ thì đánh dấu "Gấp".
- Ngày của ca đang mở thì không xin nghỉ qua app, phải gọi điều hành; ngày khác vẫn gửi được (chốt 2026-12-24).
- Hệ thống không tính số ngày phép còn lại (thuộc nhân sự của đơn vị).

## Tính công
- Xe có cả tài xế và tiếp viên: hai `ShiftAssignments` cùng xe, cùng khung giờ, khác `duty`; đúng một người có `pos_holder` và mở ca POS. Xe một người: tài xế là `pos_holder`.
- Chuyến của ca POS được tính công cho mọi người trong phân công cùng xe mà khung giờ của ca **chứa lúc chuyến bắt đầu** (tài xế và tiếp viên có thể lệch giờ ca; đổi người giữa chuyến thì chuyến thuộc về người đang trong ca lúc xuất bến; trừ người vắng hoặc đã được duyệt nghỉ). API `GET /api/v1/staff/trips` trả thêm `handover_mid_trip`, `credit_rule` (`DEPARTURE_SHIFT`) cho chuyến chạy qua giờ kết ca và `excluded_handover_trips` cho chuyến xuất bến trước giờ vào ca; `GET /api/v1/staff/payroll` trả thêm `handover_trips_count` trên từng dòng ca.
- Lương tạm tính = số chuyến (hoặc số giờ ca) × `PayRates` đang hiệu lực của đơn vị theo nhiệm vụ (người làm nhiều chức danh trong tháng được tính riêng từng chức danh) + thưởng theo mốc (`PayBonusRules`: mốc `TRIPS` cộng `amount` cho mọi chuyến của tháng ở chức danh đó, mốc `DAYS` cộng một lần theo số ngày có ca được tính lương, mỗi loại lấy mốc cao nhất đã đạt) + các khoản riêng đã duyệt (`PayAdjustments`: `ALLOWANCE` phụ cấp, `BONUS` thưởng, `BACKPAY` bù thiếu, hoặc `CORRECTION` trừ khoản cộng nhầm trỏ tới một khoản đã duyệt của cùng người, tổng trừ không vượt khoản đó).
- Khoản riêng chỉ tạo cho tháng hiện tại hoặc tháng trước, theo quy tắc hai người: Quản lý đơn vị tạo (`PENDING`), Quản lý đơn vị khác duyệt hoặc từ chối (`SELF_APPROVAL_FORBIDDEN` nếu tự duyệt); khoản chờ duyệt người tạo rút lại được; khoản đã duyệt Quản lý khác người tạo mới hủy được kèm lý do. Chỉ khoản `APPROVED` được cộng vào tạm tính và hiện trên App Nhân viên. Thuế, bảo hiểm, phạt tiền không nằm trong phạm vi; không tự trừ lương khi ca lệch tiền. Tính khi xem, không lưu thành bảng lương.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Đơn trùng ngày với đơn đang chờ hoặc đã duyệt | Không cho gửi |
| Đến giờ ca mà đơn chưa được xử lý | Đơn hết hạn (`EXPIRED`); ca vẫn của người gửi |
| Nhân viên muốn rút đơn đã duyệt | Không rút trên app; liên hệ Quản lý đơn vị vì có thể đã có người thay |
| Chuyến tự đóng do quên bấm "Kết thúc chuyến" | Vẫn tính công, ghi "Chờ xác nhận" để Quản lý đơn vị kiểm tra |
| Đổi đơn giá giữa tháng | Mỗi ca áp đơn giá hiệu lực vào ngày của ca |
| Đặt đơn giá lùi ngày | Từ chối (`PAY_RATE_BACKDATED`): `valid_from` chỉ từ hôm nay (giờ Việt Nam), trừ lần đặt đầu tiên của từng chức danh trong đơn vị |
| Ca chưa đồng bộ hết | Chuyến chưa hiện, ghi "Đang chờ đồng bộ" |

## Tiêu chí nghiệm thu (đặc tả)
- Đổi tiếp viên lúc 10:00, chuyến chạy 9:40–10:30: chỉ người ca trước được tính chuyến đó.
- Token của App Nhân viên gọi API soát vé, bán vé, mở ca bị từ chối.
- Nhân viên chỉ xem được ca, lương, đơn nghỉ của mình.
- Đơn được duyệt thì ca liên quan hiện "Cần người thay" ở màn điều độ.
