# Ghi nhận và duyệt máy nghiệp vụ (`device-enrollment`)

Tính năng: F1, F5 · Gói: P03, P08, P10 (máy quầy: P09) · Trạng thái: đặc tả đã viết (2026-12-22), máy mới phải được duyệt.

Áp dụng cho `POS`, `EXIT_READER`, `COUNTER`. Điện thoại khách đăng ký theo [dynamic-qr](dynamic-qr.md). Quyết định và rủi ro chấp nhận: [đặc tả 8.19](../00-dac-ta-tong-quan.md).

## Trạng thái máy
`PENDING` (chờ duyệt) → `ACTIVE` (dùng được) ⇄ `SUSPENDED` (tạm khóa) → `REVOKED` (đã thu hồi). Không duyệt thì `REJECTED`. Yêu cầu chờ quá 24 giờ thì tự hết hiệu lực (mặc định, chỉnh được), lần đăng nhập sau tạo yêu cầu mới.

- **Tạm khóa / mở khóa (`SUSPENDED`):** chỉ IT đơn vị thao tác, bắt buộc ghi lý do và ghi audit log. Khi tạm khóa: thu hồi mọi phiên đang mở của máy, chặn đăng nhập và quét mới; riêng lượt offline ghi **trước** lúc tạm khóa vẫn được gửi bù qua token `SYNC_ONLY` như máy bị thu hồi (không mất dữ liệu). Mở khóa chuyển thẳng về `ACTIVE`, giữ nguyên khóa công khai, khóa HMAC, biển số và chuỗi sự kiện — không phải đăng ký lại.
- **Lịch sử vòng đời thiết bị:** mọi thay đổi trạng thái (chuẩn bị, chờ duyệt, duyệt, duyệt khẩn cấp, từ chối, tạm khóa, mở khóa, thu hồi) và đổi xe gắn đầu đọc cửa ra đọc từ `audit_logs`.

## Máy mới
**Cách 1, chuẩn bị trước (quy trình chuẩn khi nhận máy và chuẩn bị máy dự phòng, vì ca đầu chạy từ 4h30–5h sáng trước giờ IT trực):** IT đơn vị đăng nhập App Soát vé hoặc App Quầy trên máy đó một lần, đặt tên → máy `ACTIVE` ngay, app tự đăng xuất IT. IT không mở ca được.

**Cách 2, nhân viên đăng nhập trên máy lạ:**
1. App sinh cặp khóa ECDSA P-256 trong Android Keystore, gửi khóa công khai kèm tài khoản, mật khẩu.
2. Server kiểm tài khoản, và nhân viên có ca được phân hôm nay đúng loại app (`CREW` cho App Soát vé, `CASHIER` cho App Quầy), đơn vị vận tải đang hoạt động ([company-onboarding](company-onboarding.md)).
3. Server ghi máy vào `Devices` theo đơn vị của nhân viên, trạng thái `PENDING`. **Chưa cấp** token, chứng chỉ, khóa HMAC.
4. App hiện màn "Máy chờ duyệt": tên người đăng nhập, loại máy và mã 6 ký tự rút từ khóa công khai. App tự hỏi lại kết quả, nhân viên không phải bấm gì.
5. IT đơn vị mở mục Thiết bị, thấy máy chờ, đối chiếu mã với máy thật, đặt tên rồi duyệt; chọn nhiều máy để duyệt một lần được. Không duyệt thì ghi lý do.
6. Duyệt xong, server cấp chứng chỉ thiết bị (device ID, loại máy, `company_id`, khóa công khai, hạn); app vào thẳng màn xác nhận ca.

**Duyệt khẩn cấp:** IT vắng thì Quản lý đơn vị duyệt được, bắt buộc ghi lý do; máy có nhãn để IT xem lại. Mọi lần duyệt, từ chối, thu hồi đều ghi audit log.

**Đầu đọc cửa ra:** chỉ theo cách 1, thêm bước chọn xe trong danh sách xe của đơn vị → máy thành `EXIT_READER`, từ đó tự chạy.

## Các lần sau
1. Server gửi chuỗi ngẫu nhiên; máy ký bằng khóa riêng, gửi kèm chứng chỉ và tài khoản nhân viên. Đầu đọc cửa ra chỉ cần phần của máy.
2. Server kiểm chữ ký, hạn, trạng thái thu hồi, và nhân viên cùng `company_id` với máy → cấp token gắn với cả người và máy.
3. App mở giao diện theo loại máy trong chứng chỉ: `POS` → soát vé, `EXIT_READER` → quẹt xuống.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Đăng nhập lần đầu khi không có ca hôm nay | Báo "Bạn chưa được phân ca hôm nay", không ghi nhận máy |
| Máy chờ duyệt gọi thẳng API mở ca, soát vé, quầy | Từ chối |
| Máy bị từ chối đăng nhập lại | Báo "Máy này không được duyệt, liên hệ IT đơn vị"; IT đổi ý thì duyệt lại từ danh sách |
| Máy hỏng giữa ca, đổi sang máy lạ | Chờ IT hoặc Quản lý đơn vị duyệt; nên có sẵn máy dự phòng đã duyệt |
| Mất máy | IT đơn vị (hoặc Quản lý đơn vị khi khẩn cấp) thu hồi chứng chỉ; máy đang offline chưa bị chặn tại chỗ, xử lý sự kiện gửi lên: [offline-sync](offline-sync.md) |
| Cài lại app hoặc xóa dữ liệu | Mất khóa; lần đăng nhập sau thành máy mới, phải duyệt lại; IT đơn vị thu hồi bản ghi cũ |
| Máy đã thu hồi được cài lại app | Thành máy mới, phải duyệt lại; nghi tài khoản bị lộ thì khóa cả tài khoản |
| Nhân viên đơn vị khác đăng nhập | Từ chối |

## Tiêu chí nghiệm thu
- Nhân viên có ca hôm nay cài app lên điện thoại riêng: chỉ thấy màn "Máy chờ duyệt", gọi thẳng API mở ca bị từ chối.
- Duyệt xong thì máy đang chờ tự vào màn xác nhận ca; các lần đăng nhập sau không phải duyệt lại.
- IT đơn vị A không thấy, không duyệt được máy của đơn vị B.
- Nhân viên không có ca hôm nay: không vào được màn soát vé, máy không được ghi nhận, gọi thẳng API cũng bị từ chối.
- Thu hồi máy: lần đăng nhập và sự kiện mới tiếp theo từ khóa đó bị từ chối.
- App Soát vé đang đăng nhập và có mạng hỏi server mỗi 5 giây, nên về màn đăng nhập trong khoảng 5 giây sau khi máy hoặc phiên bị thu hồi (chốt 2026-12-24); đầu đọc cửa ra phát hiện trong khoảng 30 giây.

## Tình trạng máy (2026-12-24)
- Lần liên lạc cuối (mọi máy), phiên bản app, pin, số lượt chưa đồng bộ (POS tự báo mỗi phút khi có mạng). Không có số tiền.
- Máy POS báo thêm (tùy chọn) `blacklist_version` và `device_time_ms` (server tính `clock_offset_ms = server_ms - device_time_ms`; nếu chưa báo thì lấy độ lệch lúc mở ca gần nhất). Lệch quá 5 phút (`|clock_offset_ms| > 300000`) thì Web Admin cảnh báo.
- Máy POS, máy quầy đang dùng mà quá 24 giờ không liên lạc thì Web Admin cảnh báo.
- Máy POS đọc phần trăm pin qua `expo-battery` và gửi kèm mỗi phút; lỗi đọc pin không làm mất báo cáo tình trạng máy. Chế độ đầu đọc cửa ra hiện chưa có API báo tình trạng máy nên chưa gửi pin.
