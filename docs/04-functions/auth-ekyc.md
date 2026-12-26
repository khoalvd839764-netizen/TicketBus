# Đăng ký, đăng nhập và eKYC (`auth-ekyc`)

Tính năng: F9 · Gói: P03, P07, P08, P09, P10, P13 · Trạng thái: đặc tả đã viết (2026-12-22).

Nguồn chuẩn: [đặc tả mục 3, 4, 8.2, 8.24](../00-dac-ta-tong-quan.md), [08-security](../08-security/README.md), [03-rbac](../03-rbac/README.md). Không chép lại quy tắc bảo mật/RBAC đã chốt, chỉ mô tả luồng.

## Đầu vào
- **Khách hàng (App Hành khách):** số điện thoại; mã OTP 6 chữ số; (khi đổi máy) xác nhận OTP thu hồi máy cũ; (khi eKYC giả lập) số CCCD, ngày hoặc năm sinh, ảnh CCCD.
- **Nhân viên, Quản lý, IT, Admin:** `username` (hoặc số điện thoại) và mật khẩu; riêng Web Admin thêm mã OTP mỗi lần đăng nhập; trên POS/Quầy gửi kèm khóa công khai ECDSA P-256 theo [device-enrollment](device-enrollment.md).
- **Đặt lại mật khẩu:** số điện thoại, mã OTP, mật khẩu mới.

## Đầu ra
- Cặp JWT access token (15 phút, mang `sid` là mã dòng `Sessions`) và refresh token (lưu băm ở `Sessions.refresh_hash`, thời hạn theo [08-security](../08-security/README.md)).
- Thông tin phiên hiện tại: `user_id`, vai trò (`UserRoles`), `company_id` (lấy từ tài khoản, không có ô chọn đơn vị), thông tin thiết bị (nếu có).
- Khách đăng ký mới: bản ghi `Users` (`status = ACTIVE`, `ekyc_verified = false`), vai trò `PASSENGER`, ví `Wallets` rỗng.
- Bản ghi `AuditLogs` cho đăng nhập quản trị, đổi mật khẩu, đăng xuất từ xa, eKYC.
- Không gửi SMS; cách xem mã OTP ở bản dev và demo: [08-security](../08-security/README.md).

## Luồng chính
### 1. Khách hàng đăng ký / đăng nhập bằng OTP
1. Khách nhập số điện thoại → server tạo `OtpChallenges` (`purpose = LOGIN`, lưu băm mã, có hạn và giới hạn lần thử).
2. Khách nhập OTP → server kiểm hạn, số lần thử, đánh dấu `used_at`.
3. Chưa có tài khoản thì tạo `Users` (`PASSENGER`) + `Wallets` rỗng; khách dùng ví và mã QR được ngay, không bắt buộc eKYC.
4. Nếu đăng nhập trên điện thoại khác máy đang `ACTIVE`: cảnh báo "QR trên máy cũ sẽ ngừng hoạt động", yêu cầu xác nhận OTP (`CHANGE_DEVICE`), thu hồi chứng chỉ máy cũ rồi cấp chứng chỉ mới theo [dynamic-qr](dynamic-qr.md).
5. Tạo phiên trong `Sessions` và trả access/refresh token.

### 2. Nhân viên, Quản lý, IT, Admin đăng nhập bằng mật khẩu
1. Người dùng nhập tài khoản và mật khẩu (không có ô chọn đơn vị).
2. Server kiểm mật khẩu Argon2, `Users.status = ACTIVE`, và loại client khớp vai trò (`CREW` → `pos`/`staff`, `CASHIER` → `counter`/`staff`, `IT`/`MANAGER`/`ADMIN` → `admin`).
3. **Web Admin:** bắt buộc xác thực thêm bước OTP mỗi lần đăng nhập, sau đó hiện màn xác nhận phiên (vai trò, đơn vị, nhãn thiết bị).
4. **POS / App Quầy:** kiểm tra trạng thái máy và cùng `company_id` theo [device-enrollment](device-enrollment.md).
5. **App Nhân viên:** lần đầu trên điện thoại mới yêu cầu xác nhận đơn vị.
6. Tạo dòng `Sessions` và trả token. Nếu cùng người có phiên hoạt động trên ≥ 2 máy, server gắn cờ để IT/Admin kiểm tra.

### 3. Làm mới token, đăng xuất và quản lý phiên
1. **Làm mới:** gửi refresh token → server đối chiếu `Sessions.refresh_hash`, kiểm `revoked_at IS NULL`, `expires_at > now()`, `Users.status = ACTIVE` → xoay refresh token và cấp access token mới.
2. **Mỗi yêu cầu API:** server kiểm `Sessions` theo `sid` trong JWT; bị khóa tài khoản hoặc thu hồi phiên có hiệu lực ngay ở yêu cầu kế tiếp.
3. **Đăng xuất / đăng xuất từ xa:** đặt `revoked_at`, `revoked_by` trong `Sessions` (quyền thu hồi theo [03-rbac](../03-rbac/README.md)).

### 4. Đặt lại mật khẩu nhân viên
1. Yêu cầu OTP (`RESET_PASSWORD`) gửi tới số điện thoại đã đăng ký.
2. Xác nhận OTP + mật khẩu mới → cập nhật `password_hash` (Argon2).
3. Server thu hồi **tất cả** phiên đang mở trong `Sessions` của người dùng đó.

### 5. eKYC giả lập trên App Hành khách
1. Khách (đã đăng nhập) chọn xác thực danh tính, gửi số CCCD, ngày hoặc năm sinh và ảnh CCCD.
2. Server băm số CCCD (`cccd_hash`), lưu thông tin nhân thân và ảnh của lần nộp mới (thay hẳn lần cũ), đặt trạng thái theo [đặc tả, đoạn "Đăng ký và eKYC"](../00-dac-ta-tong-quan.md).
3. `CENTER_CARE` xem ảnh, duyệt hoặc thu hồi; đủ `ELDERLY_MIN_AGE` (mặc định 60) thì ưu đãi gắn lúc duyệt.
4. **Thu hồi và bổ sung (chốt 2026-12-26):** thu hồi hồ sơ đã duyệt, hoặc yêu cầu bổ sung hồ sơ đang chờ, đều phải ghi lý do (`REVOKED`, web hiện "Chờ khách bổ sung"). App nhắc trên Trang chủ kèm lý do tới khi khách gửi lại.
   - Khách gửi lại ở Tài khoản, mục "Xác minh danh tính" (vẫn quét QR). Hồ sơ luôn về `PENDING_REVIEW`; web hiện "Đã bổ sung, chờ duyệt lại" kèm lý do lần trước, tới khi duyệt.
   - Khách tự sửa được bất kỳ lúc nào ở cùng mục đó; sửa thì áp lại luật duyệt như lần nộp mới.
   - Khách gửi lại đúng lúc đang được duyệt: từ chối duyệt (`EKYC_CHANGED`), người duyệt xem lại ảnh mới.

## Trường hợp lỗi
| Tình huống | Xử lý |
|---|---|
| Sai OTP hoặc quá số lần thử | Từ chối (RFC 9457), tăng `attempts`; hết lượt thì phải yêu cầu mã mới |
| OTP hết hạn hoặc đã dùng | Từ chối, yêu cầu gửi lại mã mới |
| Sai mật khẩu / tài khoản bị `LOCKED` hoặc `PENDING` | Từ chối; tài khoản `PENDING` (chờ Admin thứ 2) chưa đăng nhập được |
| Token hợp lệ về chữ ký nhưng phiên đã thu hồi hoặc user bị khóa | Trả `401` ngay lập tức |
| Nhân viên đăng nhập sai đơn vị của máy POS/quầy | Từ chối theo [device-enrollment](device-enrollment.md) |
| Số CCCD đã gắn với tài khoản khác | Từ chối (`cccd_hash` duy nhất) |
| Người cao tuổi gửi thiếu ảnh mặt trước | Từ chối (`CCCD_IMAGE_REQUIRED`) |

## Tiêu chí nghiệm thu
- Khách đăng ký bằng OTP có ví và mở được QR ngay dù `ekyc_verified = false`.
- Web Admin đăng nhập yêu cầu đủ mật khẩu + OTP và trả thông tin màn xác nhận phiên; không có ô chọn đơn vị.
- Khóa tài khoản hoặc đăng xuất từ xa làm token cũ bị `401` ở yêu cầu kế tiếp ngay lập tức.
- Đổi mật khẩu thu hồi toàn bộ phiên cũ của tài khoản.
- Ảnh eKYC chỉ xem được qua API có kiểm quyền `CENTER_CARE` và mỗi lần xem ghi audit log; số CCCD thô không được lưu.
- Đổi điện thoại khách bắt buộc OTP và thu hồi chứng chỉ máy cũ.
