# Ca làm việc và đối soát ca (`shift-reconciliation`)

Tính năng: F5 · Gói: P05, P08, P10 (ca quầy: P09) · Trạng thái: đặc tả đã viết (2026-12-20); bàn giao tiền cho Thu ngân (2026-12-22).

Quy tắc ca (một vai trò, một tuyến, một xe; nộp tiền cho Thu ngân cùng đơn vị; chỉ kết ca khi đồng bộ hết): [đặc tả mục 3](../00-dac-ta-tong-quan.md).

## Ca soát vé (POS)
1. **Mở ca:** đăng nhập trên máy POS cầm tay đã đăng ký (cần mạng) → server trả ca được phân công trong ngày (tuyến, xe; Quản lý đơn vị phân ca trên Web Admin) → nhân viên xác nhận, không tự chọn tuyến hay xe ([đặc tả 8.13](../00-dac-ta-tong-quan.md)) → tải dữ liệu tham chiếu, ghi lệch giờ ([offline-sync](offline-sync.md)). Chưa được phân ca → không mở ca. Tuyến theo số trạm: màn xác nhận ghi thêm đầu đọc cửa ra của xe, hoặc cảnh báo xe chưa có đầu đọc (người dùng thẻ NFC không được hoàn chênh) nếu tuyến bật cách `READER` ([exit-confirm](exit-confirm.md)).
2. **Trong ca:** Bắt đầu / Kết thúc chuyến ([đặc tả 8.10](../00-dac-ta-tong-quan.md)).
3. **Kết ca:** hàng đợi phải trống → POS tính `cash_collected` = tổng vé lẻ `CASH` của ca → hiện trên màn hình cho tiếp viên: số lượt theo phương thức, số vé lẻ, tiền mặt phải nộp, số chuyến → in phiếu kết ca: người nộp, tuyến, xe, giờ ca, mã ca. **Phiếu không in tiền mặt phải nộp và số vé lẻ** (2026-12-22), vì người nhận quét mã ngay trên phiếu, thấy số trước thì bước đếm mất tác dụng.
4. **Bàn giao và đối soát:** theo mục "Bàn giao tiền".

## Ca quầy
1. **Mở ca:** đăng nhập trên máy quầy đã đăng ký, nhập tiền mặt đầu ca (tiền lẻ để thối).
2. **Trong ca:** mọi thu chi tiền mặt gắn `shift_id`: thu cọc, nạp tiền; chi hoàn cọc, hoàn số dư khi trả thẻ ([card-lifecycle](card-lifecycle.md)).
3. **Kết ca:** `cash_collected` = tiền đầu ca + thu − chi + tiền nhận bàn giao từ ca khác (không cho chi tiền mặt làm `cash_collected` âm); in phiếu kết ca, cũng không in số tiền.
4. **Bàn giao:** cho Thu ngân ca sau, hoặc cho Quản lý đơn vị để nộp ngân hàng (mục "Nộp ngân hàng").

## Bàn giao tiền (2026-12-22)
1. Người nhận là Thu ngân cùng đơn vị đang mở ca, khác người nộp. Mở "Nhận bàn giao", chọn ca `CLOSED` (quét mã trên phiếu kết ca hoặc chọn trong danh sách).
2. Đếm tiền và nhập số đếm được **trước khi** hệ thống hiện số phải nộp, để không ai nhập theo số có sẵn. Xác nhận xong không sửa được.
3. Hệ thống ghi `cash_received`, `received_by`, `received_in_shift_id` rồi so với `cash_collected`:
   - Khớp → `RECONCILED`.
   - Lệch → `DISCREPANCY`; Quản lý đơn vị ghi lý do, cách xử lý (`resolved_by`), khác người đã nhận tiền.
   - Máy POS bị đánh dấu nghi vấn (chuỗi băm đứt) và Quản lý Trung tâm (Vé và khách hàng) chưa kết luận → nhập tiền xong ca luôn sang `DISCREPANCY`, kể cả khi khớp; Quản lý Trung tâm (Vé và khách hàng) xem từng lượt.
4. Tiền thực nhận (`cash_received`) cộng vào `cash_collected` của ca quầy, nên thiếu ở khâu sau thì thuộc người nhận.

**Dự phòng (không có quầy đang mở):** Quản lý đơn vị nhập tiền thực nhận trên Web Admin, cũng nhập trước khi thấy số phải nộp. Lệch thì Quản lý đơn vị khác xử lý ([03-rbac](../03-rbac/README.md)).

## Nộp ngân hàng (2026-12-24)
Việc chuyển tiền ở ngân hàng nằm ngoài hệ thống; Quản lý đơn vị ghi nhận lại trên Web Admin: số tiền, ngày nộp, ảnh chứng từ, các ca được nộp.

- Chỉ ca của đơn vị mình, đã đối soát xong (`RECONCILED`, hoặc `DISCREPANCY` đã xử lý) và tiền đang ở tay đơn vị. Ca đã gộp vào ca quầy khác (`received_in_shift_id`) không chọn được, để tiền không đếm hai lần.
- Một ca chỉ nằm trong một phiếu còn hiệu lực.
- Số nộp khác tổng `cash_received` của các ca thì bắt buộc ghi lý do.
- Ngày nộp không sau hôm nay, không trước ngày nhận tiền của ca.
- Phiếu không sửa, không xóa (database không cấp quyền); ghi `AuditLogs`.
- **Ghi nhầm thì hủy phiếu:** một Quản lý đơn vị **khác người ghi** hủy, bắt buộc ghi lý do. Phiếu cũ còn nguyên để tra cứu, các ca trở lại danh sách chờ nộp.
- Đơn vị khác không thấy (404). Không có bước xác nhận thứ hai.

## Đóng ca cưỡng bức (2026-12-22)
Dùng khi máy POS hỏng hoặc mất, để nhân viên mở được ca mới trên máy khác.
1. Quản lý đơn vị đóng ca trên Web Admin, bắt buộc ghi lý do, ghi `AuditLogs`. Máy vừa liên lạc với server trong 15 phút qua (chỉnh được) thì hiện cảnh báo trước khi cho đóng.
2. Server kết thúc chuyến đang chạy, thu hồi máy cũ, tính `cash_collected` từ các vé lẻ đã nhận được → ca `CLOSED`.
3. **Nhân viên vẫn nộp tiền như thường** theo mục "Bàn giao tiền"; người nhận đếm trước. Nhập xong ca luôn sang `DISCREPANCY`, kể cả khi khớp, vì có thể còn vé chưa gửi; Quản lý đơn vị xử lý phải khác người nhận tiền và khác người đã đóng ca (chốt 2026-12-24). Đơn vị chỉ có 2 Quản lý thì server không cho người kia nhận tiền (`NO_RESOLVER_LEFT`): Thu ngân hoặc chính người đóng ca nhận, để người kia xử lý.
4. **Máy cũ chạy lại được:** chỉ được gửi nốt hàng đợi, không mở ca được. Lượt ghi trước lúc thu hồi vẫn nhận vào ca cũ ([offline-sync](offline-sync.md)); `cash_collected` tăng thì ca đã xử lý mở lại `DISCREPANCY` và báo Quản lý đơn vị.
5. Báo cáo đối soát đếm số lần đóng cưỡng bức theo nhân viên, vì báo máy hỏng là cách giấu tiền vé lẻ chưa đồng bộ.

## Trạng thái ca
`OPEN` → `CLOSED` (đã kết, chờ nhập tiền thực nhận) → `RECONCILED` hoặc `DISCREPANCY`. Ca đóng cưỡng bức chỉ đi tới `DISCREPANCY`.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Mở ca khi đơn vị vận tải đang tạm ngừng | Không cho; ca đã mở thì chạy hết và đối soát bình thường ([company-onboarding](company-onboarding.md)) |
| Mở ca khi đang có ca mở khác (cùng tài khoản) | Không cho; phải kết ca cũ |
| Máy POS hỏng/mất giữa ca khi còn lượt chưa đồng bộ | Không kết ca trên POS được; làm theo mục "Đóng ca cưỡng bức" |
| Máy POS hết pin giữa ca | Ca vẫn `OPEN`; mở lại máy thì tiếp tục ca cũ |
| Kết ca khi còn lượt chưa đồng bộ | Không cho, POS báo số lượt còn lại |
| Nhập nhầm `cash_received` | Không sửa; ca thành `DISCREPANCY`, Quản lý đơn vị ghi lý do kèm số đúng, có audit log |
| Người nhận chính là người nộp (kiêm hai vai trò) | Không cho; phải là Thu ngân khác hoặc Quản lý đơn vị |

## Tiêu chí nghiệm thu
- Đóng cưỡng bức: nhân viên mở được ca mới ngay; tiền ca cũ vẫn phải nộp; máy cũ gửi nốt lượt sau đó thì không trùng, không mất, tiền phải nộp được tính lại.
- Bán N vé lẻ trong ca (cả offline) → màn kết ca và `cash_collected` đúng N × giá; phiếu in ra không có số tiền.
- Nhập tiền thực nhận thiếu → ca `DISCREPANCY` xuất hiện trong báo cáo đối soát.
- Hệ thống không hiện số phải nộp cho người nhận (kể cả trong phản hồi API) trước khi họ xác nhận số đếm được.
