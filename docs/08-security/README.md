# Security

Trạng thái: cơ chế chính đã chốt; quản lý khóa chi tiết chưa viết.

Nguồn chuẩn: [../00-dac-ta-tong-quan.md – mục 2, 6, 8](../00-dac-ta-tong-quan.md).

## Đã chốt
- Xác thực API bằng JWT mang mã phiên; server kiểm bảng `Sessions` ở mỗi yêu cầu ([đặc tả 8.24](../00-dac-ta-tong-quan.md)) rồi mới kiểm quyền (xem `docs/03-rbac/`).
- Mật khẩu lưu dạng băm Argon2; OTP và link đặt mật khẩu lưu dạng băm, có hạn, giới hạn số lần thử. Không gửi SMS: bản dev trả mã trong phản hồi; bản demo chỉ ghi mã vào log máy chủ, người trình bày xem bằng `tb.sh otp` (chốt 2026-12-23).
- Access token 15 phút. Refresh token: hành khách 30 ngày; nhân viên POS/quầy hết khi kết ca, tối đa 12 giờ; Quản lý, IT đơn vị và Admin 8 giờ. App Nhân viên: refresh 30 ngày, token chỉ xem ca/lương, thông báo, gửi đơn nghỉ và yêu cầu hỗ trợ ([staff-app](../04-functions/staff-app.md)). Đăng ký máy nghiệp vụ: [device-enrollment](../04-functions/device-enrollment.md). POS offline vẫn soát vé trong ca đã mở dù token hết hạn; lượt được gửi khi có mạng sau khi refresh.
- Mật khẩu nhân viên: chỉ người dùng đặt qua link/OTP gửi tới số điện thoại; quy tắc đổi số ở [03-rbac](../03-rbac/README.md).
- QR động: khóa riêng trong Android Keystore, server cấp chứng chỉ khi đăng ký; POS xác thực bằng khóa công khai (ECDSA), QR kèm timestamp, đổi mỗi 30–60 giây.
- HMAC-SHA256 cho chuỗi băm sự kiện POS (gói đồng bộ); khóa riêng từng máy, server cấp khi máy được duyệt, máy giữ trong `expo-secure-store`, server lưu dạng mã hóa.
- Thẻ NFC chỉ là mã định danh, không có dữ liệu ký trên chip. Demo dùng nút giả lập ([đặc tả 8.4](../00-dac-ta-tong-quan.md)); triển khai thật dùng MIFARE DESFire EV3 (xác thực AES) để chống sao chép (xem `docs/00-architecture/online-offline.md`, Thẻ NFC).
- CCCD: số chỉ lưu dạng mã băm, không lưu số thô. eKYC trên app và hồ sơ HSSV còn lưu ngày sinh, quê quán và ảnh CCCD để đối chiếu; ảnh chỉ tải qua API kiểm quyền `CENTER_CARE`, mỗi lần xem ghi audit log. Lượt quét CCCD trên POS chỉ lưu mã băm và năm sinh. POS nhận khóa băm riêng `cccd_hash_key` cùng lúc với `hmac_key` khi máy `ACTIVE` (giữ trong `expo-secure-store`, không lưu SQLite) để chống dò ngược dãy 12 số.
- Chống gian lận offline: Anti-Passback, Blacklist cục bộ, chữ ký QR động, ghi nợ âm ví, chuỗi băm trên log POS (xem `docs/00-architecture/online-offline.md`).
- Chống rò dữ liệu giữa các đơn vị, che số điện thoại, tra cứu khách có lý do: [03-rbac](../03-rbac/README.md) mục "Quy tắc".
- Thanh toán, định danh là mock.
- Lưu trữ: sổ cái và `ScanLogs` giữ 10 năm (chứng từ kế toán); app chỉ hiện lịch sử 12 tháng. Xóa tài khoản thì ẩn danh thông tin cá nhân (tên, SĐT), giữ giao dịch.
- App Quầy: chứng chỉ thiết bị (khóa trong Android Keystore); API quầy đòi đủ vai trò `CASHIER` + thiết bị đã đăng ký + ca mở trên đúng thiết bị ([đặc tả 8.6](../00-dac-ta-tong-quan.md)).

## Kiểm quyền nhiều lớp (đã chốt 2026-12-22)
Một yêu cầu phải qua đủ các lớp; lớp sau không tin lớp trước đã kiểm.

| Lớp | Kiểm gì | Quy tắc ở |
|---|---|---|
| Gateway | Giới hạn số lần gọi API công khai | [06-api](../06-api/README.md) |
| Phiên | Phiên còn hiệu lực trong `Sessions` | File này |
| Vai trò | API **mặc định từ chối**: chưa khai báo quyền hoặc chưa đánh dấu công khai thì không gọi được | [03-rbac](../03-rbac/README.md) |
| Máy và ca | POS, quầy: máy đã duyệt, ca đang mở đúng máy | [device-enrollment](../04-functions/device-enrollment.md) |
| Phạm vi dữ liệu | Truy vấn lọc theo đơn vị hoặc theo chủ tài khoản; báo cáo đi qua hàm chung có phạm vi | [00-architecture](../00-architecture/README.md) |
| Nghiệp vụ | Không tự duyệt, không thao tác trên tài khoản của mình | [03-rbac](../03-rbac/README.md) |
| Database | Ba tài khoản riêng, bảng chỉ thêm, ràng buộc người duyệt khác người soạn | [05-database](../05-database/README.md) |

**Rủi ro chấp nhận:** database không tự chặn đọc chéo đơn vị (không dùng Row-Level Security). Code quên lọc thì lộ dữ liệu; giảm thiểu bằng phạm vi bắt buộc và bộ test truy cập chéo.

## Đăng nhập và phiên theo đơn vị (đã chốt 2026-12-22)
- Không có ô chọn đơn vị ở bất kỳ màn đăng nhập nào: đơn vị lấy từ `company_id` của tài khoản. Chọn được thì khai gian được.
- POS, máy quầy: so đơn vị của tài khoản với đơn vị của máy, khác thì từ chối ([device-enrollment](../04-functions/device-enrollment.md)). Máy chưa được duyệt thì không có token. Máy đã duyệt không thêm bước xác nhận nào; thẻ phiên nằm ngay trên màn mở ca.
- Web Admin: mật khẩu, mã OTP mỗi lần đăng nhập, rồi màn xác nhận phiên (vai trò, đơn vị, thiết bị). Tải lại trang hay mở lại trình duyệt trong 8 giờ không phải đăng nhập lại (chốt 2026-12-23): refresh token nằm trong cookie `HttpOnly`, `SameSite=Strict`, chỉ gửi tới `/api/v1/admin/auth`; access token chỉ ở bộ nhớ.
- App Nhân viên: xác nhận đơn vị một lần ở lần đăng nhập đầu trên điện thoại đó.
- Phiên đang mở: IT đơn vị xem và đăng xuất từ xa phiên của đơn vị mình; Admin với tài khoản cấp quản lý. Một người có phiên trên hai máy cùng lúc thì đánh dấu để kiểm tra.
- Đổi mật khẩu thì mọi phiên cũ bị đăng xuất.

## Secret (chỉ ghi tên)
- `MAPTILER_KEY` – trong `config.js` (đã gitignore, tạo bằng `setup.sh`).
- `.env` (đã gitignore) – TODO: liệt kê biến, vd khóa ký JWT, chuỗi kết nối PostgreSQL (riêng cho migration, backend, báo cáo), khóa mã hóa khóa HMAC, khóa ký chứng chỉ thiết bị.
- `expo-secure-store` cho token trên app.

## Cần làm
- TODO: cách xoay vòng/thu hồi khóa HMAC và chứng chỉ thiết bị.
- Audit log bắt buộc cho thay đổi bảng giá/chính sách, gán vai trò, tạo và xác nhận tài khoản, khóa, cho nghỉ việc, đổi số điện thoại, duyệt, từ chối, thu hồi máy, tạm ngừng hoặc chấm dứt đơn vị vận tải; mọi thao tác quầy, gồm cả tra cứu khách; mỗi lần xem đầy đủ số điện thoại khách.

## File con

(chưa có)
