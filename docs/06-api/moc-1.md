# Hợp đồng API Mốc 1

Trạng thái: chuẩn cho mốc 1 (`FE01`). Mốc 2–3 bổ sung ở `FE08`.

Quy ước chung: [README.md](README.md). Trường request, response: kiểu TypeScript trong `packages/api-client/src/types/`.

## Bắt buộc đúng
- **Ca chưa nhập tiền (`OPEN`, `CLOSED`):** không API Web Admin nào trả số phải nộp (`expected_cash`, `cash_collected`, `cash_to_hand_in`) hay số vé lẻ (`ticket_count`, `counts`), kể cả `shifts/counts`, `dashboard`, `force-close`. Số này chỉ có sau `receive-cash`.
- **Báo cáo đối soát** chỉ cộng ca đã nhập tiền. Doanh thu và **mọi số lượt** ở `dashboard`, `reports` (kể cả lượt theo giờ, lượt mất mạng) chưa gồm vé lẻ của ca chưa nhận tiền, để không suy ngược ra số phải nộp.
- **Báo cáo nợ:** `collected` là phần đã trả của chính các khoản nợ phát sinh trong kỳ (trả khoản cũ trước); `accounts` là số tài khoản còn nợ.
- **Kết quả quét Đỏ, Vàng** là kết quả nghiệp vụ, trả HTTP 200.
- **Idempotency:** gửi lại cùng `event_id` trả kết quả cũ (`DUPLICATE`). Tạo lệnh nạp bắt buộc header `Idempotency-Key`; gửi lại cùng mã trả lệnh cũ (200, lần đầu 201).
- **Máy chưa duyệt** không nhận `access_token`, `refresh_token`, `certificate`, `hmac_key`, `cccd_hash_key`.
- **API POS** không trả số dư, tên, số điện thoại của khách.
- **Không đặt hộ mật khẩu:** `POST /admin/users` không nhận `password` (422).
- **Cách ly đơn vị:** bản ghi của đơn vị khác trả 404.

## Quy tắc từng nhóm
- **Hạn chờ (client):** mặc định 15 giây mỗi lời gọi, tính cả lúc đọc phản hồi; gửi sự kiện POS 2 giây. Mốc 700 ms do app POS tự đo để hiện kết quả offline, **không hủy** yêu cầu ([online-offline](../00-architecture/online-offline.md)).
- **Phiên (client):** chỉ 401 từ `refresh` là mất phiên; lỗi mạng, hết hạn chờ, 5xx thì giữ token.
- **Phiên Web Admin:** `refresh_token` trong thân phản hồi luôn rỗng; token nằm trong cookie `HttpOnly` `tb_admin_refresh`, `refresh` đọc từ cookie. Token nhớ trình duyệt 30 ngày nằm ở cookie riêng `HttpOnly` `SameSite=Strict` `tb_admin_trusted` (path `/api/v1/admin/auth/login`), không bao giờ trả trong thân phản hồi; `POST /api/v1/admin/auth/login` nhận thêm `remember_browser` (mặc định `false`).
- **Chứng minh máy:** `challenge` nhận `public_key`; nonce gắn với khóa đó, dùng một lần.
- **Máy mới:** `login` trả `PENDING`; app gọi `claim` (thân là `DeviceProof`) sau mỗi `poll_after_seconds`. `claim` trả cùng kiểu với `login`, chỉ cấp token **một lần** và trong hạn 24 giờ của yêu cầu; các lần sau phải đăng nhập bằng mật khẩu, để máy mất không tự lấy được token. `PREPARED` không có chứng chỉ, token.
  - Trước khi cấp token, `claim` kiểm lại người đăng nhập sau cùng trên máy: còn hoạt động, còn `CREW`, còn cùng đơn vị, đơn vị còn hoạt động. Đã đăng nhập bằng mật khẩu, hoặc máy do IT chuẩn bị, thì `claim` trả `ENROLLMENT_EXPIRED`.
  - Yêu cầu quá 24 giờ: không hiện ở danh sách, số đếm; `approve` trả `ENROLLMENT_EXPIRED` cho máy đó trong `results`; đăng nhập lại dùng tiếp đúng dòng cũ.
  - IT `approve` được cả máy `REJECTED` (máy có 24 giờ mới để `claim`); Quản lý đơn vị thì không (`DEVICE_NOT_PENDING`).
- **Số đếm thiết bị:** `counts.POS`, `EXIT_READER`, `COUNTER` chỉ đếm máy `ACTIVE`; `PENDING` là máy đang chờ còn hạn.
- **Sửa tài khoản (`PATCH`):** thêm `ADMIN`, `MANAGER:CENTER_OPS` hoặc `MANAGER:CENTER_CARE` có hiệu lực ngay (thu hồi phiên đang mở và trình duyệt đã nhớ, không về `PENDING`); gỡ phạm vi Trung tâm có hiệu lực ngay và thu hồi trình duyệt đã nhớ. Tài khoản cũ chờ xác nhận không sửa được (`USER_NOT_ACTIVE`); đang khóa thì Admin không đổi được vai trò. Luôn còn ít nhất 1 `ADMIN` đang hoạt động (`MIN_ACTIVE_ADMINS`, khóa giao dịch `pg_advisory_xact_lock`).
- **Dữ liệu tham chiếu:** `?assignment_id=` (tải được trước khi mở ca; bỏ trống = ca đang mở) và `?known=BLACKLIST:12,ROUTE:3`. Chỉ trả loại đã đổi; `BLACKLIST` gửi phiên bản cũ thì `full = false`, gồm `upserts`, `removals`; mỗi (`target_type`, `match_key`) một dòng, còn lý do chặn khác thì là `upsert` chứ không `removal`. Phiên bản `ROUTE`, `POLICY`, `SERVER_KEYS` là số 48 bit rút từ nội dung: chỉ so bằng nhau, không so lớn nhỏ.
- **Gửi nốt hàng đợi (`sync-token`):** thân `{public_key, challenge_id, signature}` (chứng minh máy như `claim`); trả `{sync_token, expires_in, revoked_at}`. Token chỉ gọi được `events/sync`. Sai chứng minh: 400 `DEVICE_PROOF_INVALID`; máy chưa bị thu hồi: 403 cùng mã.
- **Đổi điện thoại:** `change-otp` (`purpose = CHANGE_DEVICE`), rồi gửi `change` kèm `POST /passenger/devices`.
- **Danh sách:** `q` của `blocked-items`, `cards`, `debt-accounts` tìm theo số thẻ hoặc số điện thoại. `assignments?week_start=YYYY-MM-DD`, `review-flags?status=`, `cards?status=`, `users?q=&status=`, `devices?status=&kind=`, `shifts?status=&date=&resolved=`, `shifts/counts?date=`.
- **Duyệt máy khẩn cấp:** Quản lý đơn vị gọi `approve` phải có `emergency_reason`.
- **Nạp tiền:** tối đa `topup_max_amount` (cấu hình, mặc định 10.000.000đ) mỗi lệnh, quá thì `INVALID_AMOUNT`. Ở dev và demo, `home`, `wallet/transactions` và hỏi lệnh đều chốt các lệnh `PENDING` quá hạn của ví (trừ lệnh `VIETQR`). Khi đã có tài khoản nhận tiền được duyệt ([moc-2-3](moc-2-3.md), mục Tài khoản nhận tiền nạp ví) thì `gateways` chỉ còn `VIETQR`; lệnh `VIETQR` đang chờ có thêm `transfer {qr_payload, bank_name, account_number, account_name, content}` và chỉ thành công khi gọi `confirm`. Gửi thêm `card_id` (thẻ mình đang quản lý hộ) thì nạp vào ví chủ thẻ, không phải thẻ đó thì `NOT_FOUND`; người nạp hỏi được lệnh mình tạo khi còn quản lý, và `GET /passenger/cards` cũng chốt lệnh quá hạn của chủ thẻ.
- **Mở, kết ca:** chỉ mở phân ca `PUBLISHED` của hôm nay (giờ Việt Nam). Kết ca phải từ máy đang giữ ca (máy khác: `NOT_FOUND`, `current` trả `shift: null`); `last_seq` lớn hơn server đã nhận thì `SHIFT_EVENTS_PENDING`. Đóng cưỡng bức đưa phân ca về `PUBLISHED`.
- **Phân ca:** `CREW` bắt buộc `route_id`, `vehicle_plate`, `CASHIER` bắt buộc `counter_location`, nhân viên phải có đúng vai trò; sai thì `VALIDATION_ERROR`.
- **Excel:** `reports/{kind}/export` nhận cùng tham số với báo cáo, trả `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`.

Mã chung của endpoint cần phiên: `MISSING_TOKEN`, `INVALID_TOKEN`, `SESSION_NOT_FOUND`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `ACCOUNT_NOT_ACTIVE`, `FORBIDDEN`. Cột "Mã lỗi" chỉ ghi mã riêng.

## Sự kiện POS bị từ chối
Payload không đọc được JSON hoặc không có `event_id` hợp lệ: cả yêu cầu nhận 422 `EVENT_PAYLOAD_INVALID`. Còn lại trả 200, chỉ sự kiện đó có `status = REJECTED`, `scan = null` và `reject_code`:

| `reject_code` | Khi nào |
| --- | --- |
| `EVENT_PAYLOAD_INVALID` | Nội dung sai kiểu `PosEvent`, thiếu trường bắt buộc, `occurred_at` ngoài 2020–2100 |
| `HMAC_INVALID` | Chữ ký sai; chuỗi của máy không được đẩy |
| `EVENT_ID_CONFLICT` | `event_id` đã thuộc máy khác |
| `SEQ_CONFLICT` | `seq` đã dùng cho sự kiện khác; máy bị đánh dấu nghi vấn |
| `SHIFT_NOT_FOUND` | Ca không có hoặc không phải của người và máy này |
| `SHIFT_CLOSED` | Ca không còn `OPEN` (trừ lượt máy đã thu hồi ghi trước lúc thu hồi, gửi vào ca đóng cưỡng bức) |
| `TRIP_NOT_FOUND` | Chuyến thuộc ca khác, hoặc `TRIP_END` của chuyến chưa có |
| `METHOD_NOT_SUPPORTED` | `COMPANION`, `CHILD_QR` (làm ở `BE13`) |
| `FARE_NOT_CONFIGURED` | Không có bảng giá tại thời điểm lượt đi |
| `DEVICE_REVOKED` | Máy đã thu hồi gửi sự kiện ghi sau lúc thu hồi |

Sự kiện đúng HMAC bị từ chối vẫn đẩy chuỗi của máy. Đăng nhập trả `event_chain` (sự kiện cuối server đã nhận) để máy mất dữ liệu cục bộ đếm tiếp, không trùng `seq`. Gửi lại: `DUPLICATE` kèm `reject_code` cũ và `scan = null`; sự kiện bị từ chối vì ca lạ (`SHIFT_NOT_FOUND`) cũng được lưu (không kèm ca) nên nhận cùng câu trả lời và không bị tính là thiếu `seq`. Sự kiện không lưu được (không đọc được `seq` hoặc `kind`, `SEQ_CONFLICT`, `EVENT_ID_CONFLICT`) thì được xét lại.

Mỗi sự kiện là một giao dịch: lỗi giữa lô (vd 422) thì các sự kiện trước đã ghi, gửi lại nhận `DUPLICATE`.

## Chung và xác thực

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Gói BE | Mã lỗi | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/health` | Công khai | Chung, FE04 | BE00 | — | Đã có |
| POST | `/api/v1/passenger/auth/otp/request` | Công khai | G1, G2 | BE00 | `RATE_LIMITED` | Đã có |
| POST | `/api/v1/passenger/auth/otp/verify` | Công khai | G2 | BE00 | `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG`, `OTP_MAX_ATTEMPTS`, `ACCOUNT_NOT_ACTIVE`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/admin/auth/login` | Công khai | AG1, AG2, AG9, AG11 | BE00 | `INVALID_CREDENTIALS`, `ACCOUNT_NOT_ACTIVE`, `CLIENT_ROLE_MISMATCH`, `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG`, `OTP_MAX_ATTEMPTS`, `RATE_LIMITED` | Đã có |
| GET | `/api/v1/admin/auth/trusted-browsers` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY`, `IT` | Web Admin (Trình duyệt đã nhớ) | BE00 | — | Đã có |
| DELETE | `/api/v1/admin/auth/trusted-browsers` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY`, `IT` | Web Admin (Trình duyệt đã nhớ) | BE00 | — | Đã có |
| POST | `/api/v1/passenger/auth/refresh` | Công khai | Chung (FE02) | BE00 | `INVALID_REFRESH_TOKEN`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `ACCOUNT_NOT_ACTIVE`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/pos/auth/refresh` | Công khai | Chung (FE03, FE04) | BE00 | `INVALID_REFRESH_TOKEN`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `ACCOUNT_NOT_ACTIVE`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/admin/auth/refresh` | Công khai | Chung (FE06, FE07) | BE00 | `INVALID_REFRESH_TOKEN`, `SESSION_REVOKED`, `SESSION_EXPIRED`, `ACCOUNT_NOT_ACTIVE`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/passenger/auth/logout` | Đã đăng nhập | N1 | BE00 | `RATE_LIMITED` | Đã có |
| POST | `/api/v1/pos/auth/logout` | Đã đăng nhập | A4, F4 | BE00 | `RATE_LIMITED` | Đã có |
| POST | `/api/v1/admin/auth/logout` | Đã đăng nhập | Mọi khung Web Admin, AG11 | BE00 | `RATE_LIMITED` | Đã có |
| POST | `/api/v1/auth/password-reset/request` | Công khai | AG7 | BE00 | `RATE_LIMITED` | Đã có |
| POST | `/api/v1/auth/password-reset/confirm` | Công khai | AG8 | BE00 | `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG`, `OTP_MAX_ATTEMPTS`, `NOT_FOUND`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/staff/auth/change-password` | Đã đăng nhập (phiên khớp client) | Đổi mật khẩu | — | `FORBIDDEN`, `WRONG_OLD_PASSWORD`, `PASSWORD_SAME_AS_OLD`, `RATE_LIMITED`, `VALIDATION_ERROR` | Đã có |
| POST | `/api/v1/admin/auth/change-password` | Đã đăng nhập (phiên khớp client) | Đổi mật khẩu | — | `FORBIDDEN`, `WRONG_OLD_PASSWORD`, `PASSWORD_SAME_AS_OLD`, `RATE_LIMITED`, `VALIDATION_ERROR` | Đã có |
| POST | `/api/v1/pos/auth/change-password` | Đã đăng nhập (phiên khớp client) | Đổi mật khẩu | — | `FORBIDDEN`, `WRONG_OLD_PASSWORD`, `PASSWORD_SAME_AS_OLD`, `RATE_LIMITED`, `VALIDATION_ERROR` | Đã có |
| POST | `/api/v1/counter/auth/change-password` | Đã đăng nhập (phiên khớp client) | Đổi mật khẩu | — | `FORBIDDEN`, `WRONG_OLD_PASSWORD`, `PASSWORD_SAME_AS_OLD`, `RATE_LIMITED`, `VALIDATION_ERROR` | Đã có |

## App Hành khách (FE02)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Gói BE | Mã lỗi | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/passenger/public/routes` | Công khai | AD2 (chọn tuyến); M1–M5 ở FE08 | BE01 | `RATE_LIMITED` | Đã có |
| GET | `/api/v1/passenger/public/routes/{route_id}` | Công khai | M2, M3 ở FE08 | BE01 | `NOT_FOUND`, `RATE_LIMITED` | Đã có |
| GET | `/api/v1/passenger/me` | `PASSENGER` | N1 | BE01 | — | Đã có |
| PATCH | `/api/v1/passenger/me` | `PASSENGER` | N1 | — | `VALIDATION_ERROR`, `NAME_LOCKED_BY_EKYC` | Đã có |
| GET | `/api/v1/passenger/home` | `PASSENGER` | H1, H2, J1–J3, K1 | BE02 | — | Đã có |
| POST | `/api/v1/passenger/devices/challenge` | `PASSENGER` | H2, G4 | BE01 | — | Đã có |
| POST | `/api/v1/passenger/devices/change-otp` | `PASSENGER` | G4 | BE01 | `RATE_LIMITED` | Đã có |
| POST | `/api/v1/passenger/devices` | `PASSENGER` | H2, G4 | BE01 | `DEVICE_PROOF_INVALID`, `DEVICE_CHANGE_REQUIRED`, `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG`, `OTP_MAX_ATTEMPTS` | Đã có |
| GET | `/api/v1/passenger/topup/options` | `PASSENGER` | K1 | BE02 | — | Đã có |
| POST | `/api/v1/passenger/topup/orders` | `PASSENGER` | K1 | BE02 | `INVALID_AMOUNT`, `INVALID_GATEWAY`, `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`, `NOT_FOUND` | Đã có |
| GET | `/api/v1/passenger/topup/orders/{order_id}` | `PASSENGER` | K2 | BE02 | `NOT_FOUND` | Đã có |
| POST | `/api/v1/passenger/topup/orders/{order_id}/confirm` | `PASSENGER` | K2 | BE02 | `NOT_FOUND` (cả khi không phải lệnh `VIETQR` hoặc ngoài dev, demo) | Đã có |
| GET | `/api/v1/passenger/wallet/transactions` | `PASSENGER` | K4 | BE02 | — | Đã có |
| GET | `/api/v1/passenger/trips` | `PASSENGER` | L1 | BE03 | — | Đã có |
| GET | `/api/v1/passenger/trips/{scan_id}` | `PASSENGER` | L2, J2 | BE03 | `NOT_FOUND` | Đã có |

- `passenger/me` còn trả (2026-12-24): `status`, `created_at`, `birth_year`, `device` (điện thoại đang đăng ký, `null` nếu chưa), `unread_notifications`, `concession` (`kind`, `since`, `until`, `school`, `school_year`; `null` khi không có hoặc đã hết hạn), `concession_rules` (`student_percent`, `elderly_min_age`, `elderly_fare`).
- `passenger/home.daily_cap`: số lượt trần ngày × giá xét trần cao nhất đã đi hôm nay; `null` khi trần tắt hoặc hôm nay chưa đi lượt nào tính vào trần.

## App Soát vé (FE03, FE04)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Gói BE | Mã lỗi | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| POST | `/api/v1/pos/devices/challenge` | Công khai | A1, A6 | BE01 | — | Đã có |
| POST | `/api/v1/pos/auth/login` | Công khai | A1, A5, A6, A7 | BE00, BE01, BE03 | `INVALID_CREDENTIALS`, `ACCOUNT_NOT_ACTIVE`, `CLIENT_ROLE_MISMATCH`, `DEVICE_PROOF_INVALID`, `DEVICE_REJECTED`, `DEVICE_REVOKED`, `COMPANY_MISMATCH`, `NO_SHIFT_TODAY`, `COMPANY_SUSPENDED`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/pos/devices/enrollments/{enrollment_id}/claim` | Công khai | A6, A7 | BE01 | `NOT_FOUND`, `DEVICE_PROOF_INVALID`, `DEVICE_REJECTED`, `DEVICE_REVOKED`, `ENROLLMENT_EXPIRED`, `ACCOUNT_NOT_ACTIVE`, `CLIENT_ROLE_MISMATCH`, `COMPANY_MISMATCH`, `COMPANY_SUSPENDED` | Đã có |
| GET | `/api/v1/pos/shifts/assignments` | `CREW` | A2, A4 | BE03 | `COMPANY_SUSPENDED` | Đã có |
| POST | `/api/v1/pos/shifts/open` | `CREW` | A2 | BE03 | `SHIFT_ALREADY_OPEN`, `ASSIGNMENT_NOT_FOUND`, `COMPANY_SUSPENDED`, `DEVICE_REVOKED`, `VALIDATION_ERROR` | Đã có |
| GET | `/api/v1/pos/shifts/current` | `CREW` | A3, B1 | BE03 | — | Đã có |
| GET | `/api/v1/pos/reference` | `CREW` | A2, B6, FE04 | BE04 | `ASSIGNMENT_NOT_FOUND`, `DEVICE_REVOKED` | Đã có |
| POST | `/api/v1/pos/devices/sync-token` | Công khai (chữ ký khóa máy) | Máy đã thu hồi gửi nốt hàng đợi | BE04 | `DEVICE_PROOF_INVALID`, `VALIDATION_ERROR`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/pos/events/sync` | `CREW` | A3, B1–B8, C1–C5, D1–D6, E1–E4, F1, F2, F5, FE04 | BE03, BE04 | `DEVICE_REVOKED`, `EVENT_PAYLOAD_INVALID` | Đã có |
| POST | `/api/v1/pos/shifts/{shift_id}/close` | `CREW` | F2, F3, F4 | BE03 | `SHIFT_EVENTS_PENDING`, `SHIFT_ALREADY_CLOSED`, `NOT_FOUND` | Đã có |

## Web Admin (FE06, FE07)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Gói BE | Mã lỗi | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| GET | `/api/v1/admin/me` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY`, `IT` | AG3–AG6, AG10, menu | BE01 | — | Đã có |
| GET | `/api/v1/admin/companies` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY`, `IT` | AA4, AA5, AA6, AG10 | BE01 | — | Đã có |
| POST | `/api/v1/admin/auth/report-wrong-company` | `IT`, `MANAGER:COMPANY` | AG10 | BE01 | `NOT_FOUND` | Đã có |
| GET | `/api/v1/admin/users` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY`, `IT` | AA4, AF3, AD4, AD2 | BE00 | — | Đã có |
| GET | `/api/v1/admin/users/{user_id}` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY`, `IT` | AA6, AF5, AD5 | BE00 | `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/users` | `ADMIN`, `IT` | AA5, AA19, AF4, AF11 | BE00 | `ADMIN_ROLE_LIMIT`, `IT_ROLE_LIMIT`, `COMPANY_REQUIRED`, `COMPANY_NOT_ALLOWED`, `PHONE_EXISTS`, `PHONE_INVALID`, `PHONE_IN_OTHER_COMPANY`, `USER_CONFLICT`, `ROLES_REQUIRED`, `INVALID_ROLE_COMBINATION`, `INVALID_MANAGER_SCOPE`, `INVALID_ROLE_SCOPE`, `VALIDATION_ERROR` | Đã có |
| PATCH | `/api/v1/admin/users/{user_id}` | `ADMIN`, `IT` | AA6, AF5 | BE01 | `NOT_FOUND`, `SELF_ACTION_FORBIDDEN`, `ADMIN_ROLE_LIMIT`, `IT_ROLE_LIMIT`, `COMPANY_REQUIRED`, `USER_NOT_ACTIVE`, `MIN_ACTIVE_ADMINS`, `INVALID_ROLE_COMBINATION`, `INVALID_MANAGER_SCOPE`, `INVALID_ROLE_SCOPE`, `ROLES_REQUIRED`, `ROLE_IN_OPEN_SHIFT` | Đã có |
| POST | `/api/v1/admin/users/{user_id}/confirm` | `ADMIN` | AA4, AA19 | BE00 | `NOT_FOUND`, `USER_NOT_PENDING` | Đã có (dữ liệu cũ; mọi Admin kể cả người tạo) |
| POST | `/api/v1/admin/users/{user_id}/reject` | `ADMIN` | AA6 | BE00 | `NOT_FOUND`, `USER_NOT_PENDING`, `REASON_REQUIRED` | Đã có (dữ liệu cũ; chuyển sang `LOCKED`) |
| POST | `/api/v1/admin/me/phone-change/otp` | `ADMIN` | AA6 | — | `PHONE_INVALID`, `PHONE_EXISTS`, `PHONE_SAME_AS_OLD` | Đã có (Admin tự đổi số, gửi OTP tới số mới) |
| POST | `/api/v1/admin/me/phone-change` | `ADMIN` | AA6 | — | `PHONE_INVALID`, `PHONE_EXISTS`, `PHONE_SAME_AS_OLD`, `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG`, `OTP_MAX_ATTEMPTS` | Đã có (thu hồi phiên và trình duyệt đã nhớ) |
| POST | `/api/v1/admin/users/{user_id}/lock` | `ADMIN`, `IT`, `MANAGER:COMPANY` | AA6, AF5, AD6, AF10 | BE00 | `SELF_ACTION_FORBIDDEN`, `NOT_FOUND`, `USER_NOT_ACTIVE`, `MIN_ACTIVE_ADMINS` | Đã có |
| POST | `/api/v1/admin/users/{user_id}/unlock` | `ADMIN`, `IT` | AA6, AF5 | BE00 | `NOT_FOUND`, `USER_NOT_LOCKED` | Đã có |
| POST | `/api/v1/admin/users/{user_id}/password-reset-link` | `ADMIN`, `IT` | AA6, AF5 | BE01 | `NOT_FOUND`, `USER_NOT_ACTIVE`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/admin/users/{user_id}/resend-activation` | `IT` | AF5 | — | `NOT_FOUND`, `USER_NOT_PENDING`, `RATE_LIMITED` | Đã có |
| POST | `/api/v1/admin/users/{user_id}/phone-change` | `IT`, `ADMIN` | AF5, AA6 | BE00 | `NOT_FOUND`, `PHONE_EXISTS`, `SELF_ACTION_FORBIDDEN`, `USER_NOT_ACTIVE`, `PHONE_INVALID`, `PHONE_CHANGE_EXISTS` | Đã có (Admin: áp dụng ngay; IT: chờ Quản lý đơn vị) |
| POST | `/api/v1/admin/users/{user_id}/confirm-phone-change` | `MANAGER:COMPANY`, `ADMIN` | AD5, AA6 | BE00 | `NOT_FOUND`, `NO_PENDING_PHONE`, `SELF_APPROVAL_FORBIDDEN` (chỉ nhân viên), `PHONE_EXISTS`, `SELF_ACTION_FORBIDDEN`, `PHONE_CHANGE_STALE` | Đã có (Admin: xử lý dữ liệu cũ, kể cả người đề nghị) |
| POST | `/api/v1/admin/users/{user_id}/reject-phone-change` | `MANAGER:COMPANY`, `ADMIN` | AD5, AA6 | BE01 | `NOT_FOUND`, `NO_PENDING_PHONE` | Đã có |
| GET | `/api/v1/admin/users/{user_id}/offboard-check` | `IT`, `MANAGER:COMPANY` | AF10 | BE01 | `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/users/{user_id}/offboard` | `IT` | AF10 | BE00 | `SELF_ACTION_FORBIDDEN`, `NOT_FOUND`, `OFFBOARD_BLOCKED` | Đã có |
| GET | `/api/v1/admin/sessions` | `ADMIN`, `IT` | AA18, AF9 | BE00 | — | Đã có |
| POST | `/api/v1/admin/sessions/{session_id}/revoke` | `ADMIN`, `IT` | AA18, AF9 | BE00 | `NOT_FOUND` | Đã có |
| GET | `/api/v1/admin/devices` | `IT`, `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` | AF6, AF12, AE1 | BE01 | — | Đã có |
| POST | `/api/v1/admin/devices/approve` | `IT`, `MANAGER:COMPANY` | AF8, AF12, AE17 | BE01 | `REASON_REQUIRED`, `DEVICE_NOT_PENDING`, `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/devices/{device_id}/reject` | `IT`, `MANAGER:COMPANY` | AF6, AF8, AF12 | BE01 | `REASON_REQUIRED`, `DEVICE_NOT_PENDING`, `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/devices/{device_id}/revoke` | `IT`, `MANAGER:COMPANY` | AF6, AE1, AE8 | BE01 | `REASON_REQUIRED`, `DEVICE_ALREADY_REVOKED`, `NOT_FOUND` | Đã có |
| GET | `/api/v1/admin/assignments` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS` | AD2 | BE03 | — | Đã có |
| POST | `/api/v1/admin/assignments` | `MANAGER:COMPANY` | AD2 | BE03 | `SHIFT_CONFLICT`, `USER_NOT_ACTIVE`, `NOT_FOUND`, `VALIDATION_ERROR` | Đã có |
| POST | `/api/v1/admin/assignments/{assignment_id}/cancel` | `MANAGER:COMPANY` | AD2 | BE03 | `NOT_FOUND`, `ASSIGNMENT_NOT_CANCELLABLE` | Đã có |
| GET | `/api/v1/admin/shifts/counts` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS` | AE2, AE6, AE7, AE14 | BE05 | — | Đã có |
| GET | `/api/v1/admin/shifts` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS` | AE2, AE6, AE7, AE14, AE18 | BE05 | — | Đã có |
| POST | `/api/v1/admin/shifts/{shift_id}/receive-cash` | `MANAGER:COMPANY` | AE15, AE16 | BE05 | `SHIFT_NOT_CLOSED`, `SELF_RECEIVE_FORBIDDEN`, `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/shifts/{shift_id}/resolve` | `MANAGER:COMPANY` | AE2, AE14 | BE05 | `SELF_RESOLVE_FORBIDDEN`, `SHIFT_NOT_DISCREPANCY`, `ALREADY_RESOLVED`, `REASON_REQUIRED`, `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/shifts/{shift_id}/force-close` | `MANAGER:COMPANY` | AE18 | BE03 | `DEVICE_RECENTLY_SEEN`, `SHIFT_ALREADY_CLOSED`, `REASON_REQUIRED`, `NOT_FOUND` | Đã có |
| GET | `/api/v1/admin/blocked-items` | `MANAGER:CENTER_CARE` | AC1 | BE05 | — | Đã có |
| GET | `/api/v1/admin/debt-accounts` | `MANAGER:CENTER_CARE` | AC6 | BE05 | — | Đã có |
| GET | `/api/v1/admin/cards` | `MANAGER:CENTER_CARE` | AC7 | BE05 | — | Đã có |
| GET | `/api/v1/admin/cards/{card_id}` | `MANAGER:CENTER_CARE` | AC8 | BE05 | `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/cards/{card_id}/lock` | `MANAGER:CENTER_CARE` | AC8 | BE05 | `REASON_REQUIRED`, `SELF_ACTION_FORBIDDEN`, `CARD_RETIRED`, `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/cards/{card_id}/unlock` | `MANAGER:CENTER_CARE` | AC8 | BE05 | `REASON_REQUIRED`, `SELF_ACTION_FORBIDDEN`, `CARD_RETIRED`, `NOT_FOUND` | Đã có |
| GET | `/api/v1/admin/review-flags` | `MANAGER:CENTER_CARE` | AC4 | BE05 | — | Đã có |
| GET | `/api/v1/admin/review-flags/{flag_id}` | `MANAGER:CENTER_CARE` | AC10 | BE05 | `NOT_FOUND` | Đã có |
| POST | `/api/v1/admin/review-flags/{flag_id}/resolve` | `MANAGER:CENTER_CARE` | AC4, AC10 | BE05 | `NOT_FOUND`, `ALREADY_RESOLVED`, `REASON_REQUIRED` | Đã có |
| GET | `/api/v1/admin/dashboard` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY` | AA1, AB5, AD7 | BE05 | — | Đã có |
| GET | `/api/v1/admin/dashboard/attention` | `ADMIN` | Tổng quan Admin, Chờ duyệt, menu | P10 | — | Đã có |
| GET | `/api/v1/admin/dashboard/center-attention` | `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` | Tổng quan Trung tâm, menu | P10 | — | Đã có |
| GET | `/api/v1/admin/reports/{kind}` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY` | AA7, AA12, AA13, AC5, AC12, AC13, AE3, AE11, AE12 | BE05 | `INVALID_REPORT_KIND`, `VALIDATION_ERROR` | Đã có |
| GET | `/api/v1/admin/reports/{kind}/export` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY` | AA7, AA12, AA13, AC5, AC12, AC13, AE3, AE11, AE12 | BE05 | `INVALID_REPORT_KIND`, `VALIDATION_ERROR` | Đã có |

- `GET /api/v1/admin/dashboard`: trả thêm `as_of` (giờ server tính số liệu), `compare` (`{wallet_today, wallet_prev_week}`, chỉ phần thu qua ví từ sổ cái cùng công thức `query_revenue_rows`, tính tới cùng giờ phút của hôm nay và cùng thứ tuần trước — giữ `revenue_prev_week` cho client cũ), và `top_routes` (chỉ khi phạm vi toàn hệ thống, `null` với Quản lý đơn vị; tối đa 5 tuyến, bỏ tuyến 0 lượt; gồm `{route_id, ref, name, rides, revenue, crowding}`, trong đó `crowding` chỉ là `LOW` | `MEDIUM` | `HIGH` | `UNKNOWN`, không trả số khách hay phần trăm). Tách phạm vi Trung tâm theo hợp quyền: người chỉ giữ `CENTER_OPS` nhận `debt`, `open_review_flags` là `null`; người chỉ giữ `CENTER_CARE` nhận `revenue`, `revenue_prev_week`, `compare`, `discrepancy_shifts` (và `revenue` từng dòng) là `null`; người giữ cả hai nhận đủ.
- `GET /api/v1/admin/dashboard/attention` (chỉ `ADMIN`, đọc qua `get_report_db`): trả `{as_of, open_sos, change_requests: {total, actionable, overdue, nearest_effective_from}, pending_users, pending_phone_changes, discrepancy_shifts, open_review_flags}`.
  - `change_requests.overdue`: yêu cầu `PENDING` không thuộc `REFUND`/`COMPANY`/`PAYEE` có `effective_from` rỗng hoặc `<= hôm nay` (giờ Việt Nam). `actionable` loại yêu cầu quá hạn và yêu cầu do chính Admin đang đăng nhập soạn.
  - `pending_users`, `pending_phone_changes`: giữ trường để tương thích API; đếm dữ liệu cũ của cấp quản lý (kể cả đề nghị do chính Admin hiện tại tạo/đề nghị, vì một Admin bất kỳ đều xử lý được; đổi số vẫn loại `PENDING` và đề nghị không do `ADMIN` lập). Web Admin đã bỏ ô "Tài khoản chờ xác nhận" khỏi trang Cần xử lý.
- `GET /api/v1/admin/dashboard/center-attention` (chỉ `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`): trả `{as_of, ops, care}`; phạm vi nào không giữ thì `null`. Không trả tên, số điện thoại hay nội dung phản ánh.
- `GET /api/v1/admin/reports/{kind}` và `/export`: kiểm phạm vi theo `kind` (hợp quyền) trong service: `revenue`, `reconciliation`, `offline` cần `ADMIN`, `MANAGER:COMPANY` hoặc `MANAGER:CENTER_OPS`; `debt` cần `ADMIN`, `MANAGER:COMPANY` hoặc `MANAGER:CENTER_CARE` (sai phạm vi trả 403 `FORBIDDEN`).

## Mã lỗi (RFC 9457)

| Mã lỗi | HTTP | Ý nghĩa |
| --- | --- | --- |
| `MISSING_TOKEN` | 401 | Không gửi access token |
| `INVALID_TOKEN` | 401 | Access token sai hoặc hết hạn |
| `SESSION_NOT_FOUND` | 401 | Phiên không tồn tại |
| `SESSION_EXPIRED` | 401 | Phiên hết hạn |
| `SESSION_REVOKED` | 401 | Phiên đã đăng xuất hoặc bị thu hồi |
| `INVALID_REFRESH_TOKEN` | 401 | Refresh token không hợp lệ |
| `INVALID_CREDENTIALS` | 401 | Sai tài khoản hoặc mật khẩu |
| `ACCOUNT_NOT_ACTIVE` | 401 (phiên, refresh), 403 (đăng nhập, `claim`) | Tài khoản bị khóa hoặc chờ xác nhận |
| `FORBIDDEN` | 403 | Sai vai trò |
| `CLIENT_ROLE_MISMATCH` | 403 | Vai trò không đăng nhập được client này |
| `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG` | 400 | OTP không dùng được |
| `OTP_MAX_ATTEMPTS` | 429 | Nhập sai quá số lần |
| `RATE_LIMITED` | 429 | Gateway chặn vì gọi dồn |
| `VALIDATION_ERROR` | 422 | Thân hoặc tham số sai |
| `NOT_FOUND` | 404 | Không có, hoặc thuộc đơn vị khác |
| `DEVICE_PROOF_INVALID` | 400 | Chữ ký, nonce hoặc khóa không khớp |
| `DEVICE_CHANGE_REQUIRED` | 409 | Tài khoản đang dùng trên máy khác |
| `DEVICE_REJECTED` | 403 | Máy bị từ chối, `reason` kèm lý do |
| `DEVICE_REVOKED` | 403 | Máy đã thu hồi |
| `ENROLLMENT_EXPIRED` | 410 | Yêu cầu quá 24 giờ, kể cả đã duyệt |
| `COMPANY_MISMATCH` | 403 | Khác đơn vị với máy, kèm `device_company_name`, `user_company_name` |
| `COMPANY_SUSPENDED` | 403 | Đơn vị đang tạm ngừng |
| `NO_SHIFT_TODAY` | 403 | Chưa được phân ca hôm nay |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | Thiếu `Idempotency-Key` |
| `IDEMPOTENCY_KEY_REUSED` | 409 | Mã đã dùng cho lệnh khác |
| `SHIFT_EVENTS_PENDING` | 409 | Còn sự kiện chưa gửi |
| `DEVICE_RECENTLY_SEEN` | 409 | Máy vừa liên lạc, gửi lại kèm `confirm_recent_contact: true` |
| `CARD_RETIRED` | 409 | Thẻ đã trả hoặc đã đổi thẻ mới, không khóa hay mở khóa được |
| `SELF_RECEIVE_FORBIDDEN`, `SELF_RESOLVE_FORBIDDEN` | 403 | Tự nhận tiền hoặc tự xử lý lệch |
| `NO_RESOLVER_LEFT` | 409 | Nhận tiền ca đóng cưỡng bức mà sau đó không còn Quản lý nào được xử lý lệch |
| `OFFBOARD_BLOCKED` | 409 | Còn ca hoặc phiên chưa xong |
| `NETWORK_ERROR` | 0 (client) | Mất mạng |
| `TIMEOUT_ERROR` | 0 (client) | Quá hạn chờ của client |
