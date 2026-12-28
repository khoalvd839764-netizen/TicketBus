# Hợp đồng API Mốc 2–3

Trạng thái: chuẩn cho mốc 2–3 (`FE08`). Bổ sung tiếp [moc-1.md](moc-1.md).

Quy ước chung: [README.md](README.md). Trường request, response: kiểu TypeScript trong `packages/api-client/src/types/`.

## Bắt buộc đúng
- **Ảnh CCCD:** eKYC và hồ sơ ưu đãi lưu ảnh đối chiếu ngoài `static/`, chỉ tải qua API kiểm quyền; không lưu số CCCD thô.
- **Ảnh giấy tờ HSSV** chỉ tải qua `GET /api/v1/admin/concession-applications/{id}/document` (hoặc `/passenger/...` của chính chủ), có kiểm quyền; không trả URL tĩnh công khai.
- **Bổ sung phần còn thiếu của Mốc 1 (`BE05`):**
  - Khách xem thẻ của mình / thẻ quản lý hộ và báo mất có OTP (`purpose = REPORT_LOST`).
  - Web Admin: xem đủ số điện thoại có lý do và ghi `AuditLogs`; nút "Giữ khóa, báo khách" (`hold-and-notify`); báo Quản lý khác khi có ca lệch (`notify-discrepancy`).
- **Hoàn chênh & vé kỳ idempotent:** gửi lại cùng `scan_id` / `Idempotency-Key` hoặc gửi đồng thời chỉ ghi một bút toán sổ cái.
- **Báo cáo đối soát & số lượt Quản lý:** vẫn tuyệt đối bỏ vé lẻ của ca chưa nhận tiền (`OPEN`, `CLOSED`).
- **Mọi con số tính giá** đọc từ `fare_policies`, `fare_stop_bands`, `time_bands`, `pass_prices` tại thời điểm lượt đi.
- **Bản dev vs release:** tọa độ giả trên App Hành khách và xe giả gửi vị trí trên POS chỉ bật khi `__DEV__` (không tồn tại trong bản release).

---

## 1. Bổ sung phần còn thiếu của Mốc 1 (`BE05` / `N2`)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/passenger/cards` | `PASSENGER` | N2 | — |
| POST | `/api/v1/passenger/cards/{card_id}/report-lost/otp` | `PASSENGER` | N2 | `NOT_FOUND`, `CARD_NOT_ACTIVE`, `RATE_LIMITED` |
| POST | `/api/v1/passenger/cards/{card_id}/report-lost` | `PASSENGER` | N2 | `NOT_FOUND`, `CARD_NOT_ACTIVE`, `OTP_INVALID`, `OTP_USED`, `OTP_EXPIRED`, `OTP_WRONG`, `OTP_MAX_ATTEMPTS` |
| POST | `/api/v1/admin/users/{user_id}/reveal-phone` | `MANAGER:CENTER_CARE` (Thu ngân xem ở App Quầy) | AA6, AF5, AD5, AC7 | `NOT_FOUND`, `VALIDATION_ERROR` |
| POST | `/api/v1/admin/review-flags/{flag_id}/hold-and-notify` | `MANAGER:CENTER_CARE` | AC8 | `NOT_FOUND`, `ALREADY_RESOLVED`, `VALIDATION_ERROR` |
| POST | `/api/v1/admin/shifts/{shift_id}/notify-discrepancy` | `MANAGER:COMPANY` | AC2, AC3 | `NOT_FOUND`, `SHIFT_NOT_DISCREPANCY`, `VALIDATION_ERROR` |

- `GET /api/v1/passenger/cards`: trả `{ owned: PassengerCard[], managed: PassengerCard[] }`.
- `POST .../report-lost`: thân `{ otp_challenge_id, code, reason? }`; khóa thẻ (`status = LOCKED`), thêm `Blacklist` (`LOST`), tăng phiên bản danh sách chặn.
- `POST .../reveal-phone`: thân `{ reason }`; ghi `AuditLogs` action `REVEAL_PHONE`; trả `{ phone }`.
- `POST .../hold-and-notify`: thân `{ note }`; giữ trạng thái khóa thẻ, đánh dấu kết luận `CONFIRMED`, gửi thông báo cho khách.
- `POST .../notify-discrepancy`: thân `{ recipient_user_id?, note }`; tạo thông báo cho Quản lý khác cùng đơn vị (hoặc Trung tâm); `recipient_user_id` ngoài nhóm này trả `NOT_FOUND`.

---

## 2. Giá đầy đủ, vé kỳ, xác nhận xuống & vị trí xe (`BE07`, `FE08`)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/passenger/public/fare-preview` | Công khai (tùy chọn phiên) | M3, M5 | `NOT_FOUND`, `VALIDATION_ERROR` |
| GET | `/api/v1/passenger/public/routes/{route_id}/crowding` | Công khai | M1, M2 | `NOT_FOUND` |
| GET | `/api/v1/passenger/public/stops` | Công khai | M1 | `RATE_LIMITED` |
| GET | `/api/v1/passenger/passes/options` | `PASSENGER` | K3 | — |
| GET | `/api/v1/passenger/passes` | `PASSENGER` | K5 | — |
| POST | `/api/v1/passenger/passes` | `PASSENGER` | K3 | `INSUFFICIENT_BALANCE`, `ACCOUNT_HAS_DEBT`, `VALIDATION_ERROR`, `INVALID_PASS_KIND`, `ROUTE_REQUIRED`, `IDEMPOTENCY_KEY_REQUIRED`, `NOT_FOUND` |
| POST | `/api/v1/passenger/passes/{pass_id}/cancel` | `PASSENGER` | K6 | `NOT_FOUND`, `PASS_ALREADY_ACTIVATED`, `PASS_ALREADY_CANCELLED`, `PASS_ACTIVATE_EXPIRED` |
| GET | `/api/v1/passenger/active-trip` | `PASSENGER` | H1, H3, H6 | — |
| POST | `/api/v1/passenger/exit-confirm` | `PASSENGER` | H4, H5, H6, J5–J7 | `EXIT_METHOD_DISABLED`, `NO_OPEN_BOARDING`, `GPS_ACCURACY_LOW`, `EXIT_STOP_NOT_FOUND`, `LEFT_STOP_EARLY`, `MOCK_LOCATION_DETECTED`, `VEHICLE_NEAR`, `EXIT_NOT_ON_ROUTE`, `ALREADY_EXITED`, `MEASURE_TIME_INVALID`, `MEASURE_TOO_CLOSE`, `DEVICE_REQUIRED`, `EXIT_ID_CONFLICT`, `EXIT_SIGNATURE_INVALID`, `EXIT_REQUEST_EXPIRED`, `VALIDATION_ERROR` |
| POST | `/api/v1/passenger/trips/{scan_id}/rating` | `PASSENGER` | H5, L2 | `NOT_FOUND`, `VALIDATION_ERROR` |
| POST | `/api/v1/pos/vehicle-positions` | `CREW` | POS (`FE08`) | `TRIP_NOT_FOUND`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/reports/phone-only-exits` | `MANAGER:CENTER_OPS`, `ADMIN` | Báo cáo | `VALIDATION_ERROR` |

Quy tắc chính:
- `GET /api/v1/passenger/public/fare-preview?route_id=&direction=OUT&from_seq=1&to_seq=10`: trả giá gốc bậc cao nhất, giá theo số trạm, giá sau giảm thấp điểm, giá sau ưu đãi (nếu đã đăng nhập), dòng chi tiết từng bước, và `exit_methods`.
- `POST /api/v1/passenger/exit-confirm`: thân `{ exit_id, scan_on_id?, lat1, lng1, accuracy1_m, measured_at1, lat2, lng2, accuracy2_m, measured_at2, is_mocked?, offline_samples?, signature }`:
  - `signature` (bắt buộc): chữ ký ECDSA P-256/SHA-256, DER base64, bằng khóa thiết bị của khách (khóa QR động), trên chuỗi UTF-8:
    `TBEXIT1:{exit_id}|{scan_on_id hoặc rỗng}|{lat1},{lng1},{acc1},{t1}|{lat2},{lng2},{acc2},{t2}|{1 nếu is_mocked, không thì 0}|{hash}`
    - `exit_id`, `scan_on_id`: chữ thường. `lat`, `lng`: đúng 6 số thập phân; `acc`: đúng 1 số thập phân; `t`: epoch mili giây, số nguyên. App làm tròn giá trị **trước** khi gửi.
    - `hash`: SHA-256 hex thường, đủ 64 ký tự, của các mẫu `offline_samples` dạng `lat,lng,acc,t` (cùng định dạng) nối bằng `;`; không có mẫu thì băm chuỗi rỗng.
    - Vector chung: `exit_id` `0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b`, không `scan_on_id`, lần 1 `(10.776900,106.700900,10.0,1766450400000)`, lần 2 `(10.776912,106.700888,8.5,1766450430000)`, không giả lập, một mẫu `(10.777900,106.700900,12.0,1766450445000)` cho ra:
      `TBEXIT1:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b||10.776900,106.700900,10.0,1766450400000|10.776912,106.700888,8.5,1766450430000|0|e4aba5c1a1eb00e8f562e438fc1c1bce0fad50b0ae2c441f741abd37065cde9c`
    - Server từ chối (`EXIT_SIGNATURE_INVALID`) khi thiếu chữ ký hoặc sai; tài khoản không còn điện thoại đang hoạt động thì `DEVICE_REQUIRED`.
  - `scan_on_id`: màn QR không có chuyến đang đi thì gửi `null`.
  - `exit_id` (UUID) là khóa chống gửi trùng: đã hoàn thì gửi lại trả kết quả cũ (`duplicate: true`).
  - `lat1/lat2` luôn là hai lần đo đầu ở gần trạm. Khi `WAITING_BUS`, app gửi lại **cùng** `exit_id`, giữ nguyên hai lần đo đầu và thêm các lần đo sau vào `offline_samples` (`{ lat, lng, accuracy_m, measured_at }`). Mẫu sau không cần gần trạm, chỉ tính trong `EXIT_WAIT_SECONDS` sau lần đo 2.
  - Giờ đo: sau giờ lên xe, không ở tương lai, không quá `OFFLINE_EXIT_MAX_HOURS`; lần 2 cách lần 1 ít nhất `EXIT_SECOND_MEASURE_S` (cho lệch 5 giây).
  - Kết quả HTTP 200 gồm `status`: `REFUNDED` | `WAITING_BUS` | `PENDING_OFFLINE_ON` | `REJECTED`.
  - Khi `REFUNDED`: trả `gps_check` (`THREE_WAY` | `PHONE_ONLY`), `bus_distance_m`, `refund_amount`, `stops_traveled`, `stop_off_name`, `final_fare`, `wallet_balance`, `debt_balance`.
  - `PENDING_OFFLINE_ON`: chỉ khi server chưa thấy lượt lên. Gửi lại cùng `exit_id` trả trạng thái hiện có: còn chờ, `REFUNDED` (`duplicate: true`), hoặc `REJECTED` kèm lý do (`EXIT_REQUEST_EXPIRED`, `VEHICLE_NEAR`, …). `exit_id` của người khác trả `REJECTED` `EXIT_ID_CONFLICT`.
  - Thông báo: `EXIT_REFUNDED`, `EXIT_REJECTED`, `EXIT_PENDING_EXPIRED`.
  - Khi chưa có vị trí xe (hoặc cũ quá `EXIT_BUS_STALE_SECONDS`, hoặc chuyến `incident = true`): chỉ dùng 2 lần đo GPS điện thoại và ghi `gps_check = PHONE_ONLY`.
- Giá vé lẻ của tuyến theo số trạm là bậc cao nhất đi được theo số trạm của **chiều đang chạy**:
  - `GET /api/v1/pos/reference`, mục `ROUTE`: `ticket_price` (giá cao hơn của hai chiều) và `ticket_price_by_direction: { "OUT": number, "BACK": number }`. POS thu và in vé `CASH` theo chiều của chuyến; server ghi nhận đúng giá đó.
  - `GET /api/v1/passenger/public/routes`: `listed_fare` là giá cao hơn; `GET .../routes/{route_id}` có thêm `directions[].listed_fare`.
- Số tiền và `fare_rule_applied` ở lịch sử chuyến (`/passenger/trips`) là số sau tính lại và hoàn chênh, không phải giá lúc quét.
- `POST /api/v1/pos/vehicle-positions`: thân `{ trip_id?, vehicle_plate?, lat, lng, accuracy_m?, recorded_at }`; tách khỏi hàng đợi HMAC của lượt quét; mất mạng thì bỏ, không xếp hàng. Chỉ nhận từ máy đang giữ ca mở; `trip_id` phải thuộc ca đó; biển số lấy từ ca (bỏ qua `vehicle_plate`); `recorded_at` theo giờ máy, server cộng độ lệch giờ của ca.

---

## 3. eKYC giả lập, ưu đãi HSSV, trẻ em & thông báo (`BE13`, `FE08`)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/passenger/ekyc/verify` | `PASSENGER` | G3, G5, G6 | `CCCD_ALREADY_BOUND`, `CCCD_IMAGE_REQUIRED`, `VALIDATION_ERROR` |
| GET | `/api/v1/passenger/concession-applications` | `PASSENGER` | N5 | — |
| POST | `/api/v1/passenger/concession-applications` | `PASSENGER` | N5 | `VALIDATION_ERROR`, `APPLICATION_PENDING` |
| GET | `/api/v1/passenger/concession-applications/{id}/document` | `PASSENGER` | N5 | `NOT_FOUND` |
| GET | `/api/v1/passenger/child-passes` | `PASSENGER` | N3 | — |
| POST | `/api/v1/passenger/child-passes` | `PASSENGER` | N4 | `CHILD_AGE_INVALID`, `VALIDATION_ERROR` |
| POST | `/api/v1/passenger/child-passes/{id}/lock` | `PASSENGER` | N3 | `NOT_FOUND` |
| POST | `/api/v1/passenger/child-passes/{id}/rotate` | `PASSENGER` | N3 | `NOT_FOUND`, `CHILD_PASS_EXPIRED` |
| GET | `/api/v1/passenger/notifications` | `PASSENGER` | N6 | — |
| POST | `/api/v1/passenger/notifications/{id}/read` | `PASSENGER` | N6 | `NOT_FOUND` |
| GET | `/api/v1/staff/notifications` | `CREW`, `CASHIER` (phiên `staff`) | App Nhân viên | `FORBIDDEN` |
| POST | `/api/v1/staff/notifications/{id}/read` | `CREW`, `CASHIER` (phiên `staff`) | App Nhân viên | `FORBIDDEN`, `NOT_FOUND` |
| GET | `/api/v1/passenger/complaints` | `PASSENGER` | L3, N7 | — |
| GET | `/api/v1/passenger/complaints/{complaint_id}/attachments/{attachment_id}` | `PASSENGER` (khiếu nại của mình) | Ảnh minh chứng | `NOT_FOUND` |
| POST | `/api/v1/passenger/complaints` | `PASSENGER` | L3 | `VALIDATION_ERROR`, `NOT_FOUND` |
| GET | `/api/v1/admin/concession-applications` | `MANAGER:CENTER_CARE`, `ADMIN` | FE09 (`full_name`, `phone_masked` chỉ trả cho `MANAGER:CENTER_CARE`) | — |
| GET | `/api/v1/admin/concession-applications/{id}` | `MANAGER:CENTER_CARE`, `ADMIN` | FE09 (`full_name`, `phone_masked` chỉ trả cho `MANAGER:CENTER_CARE`) | `NOT_FOUND` |
| GET | `/api/v1/admin/concession-applications/{id}/document` | `MANAGER:CENTER_CARE`, `ADMIN` | FE09 | `NOT_FOUND` |
| POST | `/api/v1/admin/concession-applications/{id}/review` | `MANAGER:CENTER_CARE` | FE09 | `NOT_FOUND`, `SELF_REVIEW_FORBIDDEN`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/concession-applications/{id}/cccd-document` | `MANAGER:CENTER_CARE` | Web: duyệt hồ sơ | `NOT_FOUND` |
| GET | `/api/v1/admin/ekyc-profiles?status=` | `MANAGER:CENTER_CARE` | Web: định danh (`status=RESUBMITTED`: đã bổ sung, chờ duyệt lại) | — |
| GET | `/api/v1/admin/ekyc-profiles/{user_id}/images/{side}` | `MANAGER:CENTER_CARE` | Web: định danh (`side`: `front` hoặc `back`) | `NOT_FOUND` |
| POST | `/api/v1/admin/ekyc-profiles/{user_id}/approve` | `MANAGER:CENTER_CARE` | Web: định danh (`submitted_at?`) | `NOT_FOUND`, `EKYC_NOT_PENDING`, `EKYC_CHANGED` |
| POST | `/api/v1/admin/ekyc-profiles/{user_id}/revoke` | `MANAGER:CENTER_CARE` | Web: định danh (`reason`) | `NOT_FOUND`, `EKYC_ALREADY_REVOKED`, `REASON_REQUIRED` |

Quy tắc chính:
- `POST /api/v1/passenger/ekyc/verify`: thân `{ cccd_number, birth_year, birth_date?, full_name?, hometown?, qr_verified?, cccd_front_base64?, cccd_back_base64?, selfie_base64? }`. Trả `ekyc_status`; luật duyệt ở [đặc tả, đoạn "Đăng ký và eKYC"](../00-dac-ta-tong-quan.md). Băm giống POS (HMAC-SHA256 với `cccd_hash_key`), `users.cccd_hash` duy nhất; `birth_date` có thì `birth_year` suy từ đó.
- `GET /api/v1/passenger/me` có thêm `ekyc_status`, `ekyc_revoked_reason`. Hồ sơ HSSV có `has_cccd_document`; nộp (App hoặc quầy) nhận thêm `cccd_document_base64`.
- `POST /api/v1/passenger/concession-applications`: `multipart/form-data` hoặc JSON có `school`, `school_year`, `document_base64` / file; server lưu ngoài `static/` và chỉ trả qua endpoint `/document` có kiểm quyền. Chỉ nhận ảnh JPEG/PNG tối đa 5 MB (JSON `document_base64`); `school_year` dạng `YYYY-YYYY`, là năm học hiện tại hoặc kế tiếp (tính từ 1/10).
- `POST /api/v1/passenger/child-passes`: kiểm tuổi `INFANT_MAX_AGE <= age < CHILD_MAX_AGE`; tạo mã QR ký ECDSA (`TBC1:...`) chỉ chứa `{ child_pass_id, qr_version, valid_until }`, không chứa tên hay ngày sinh. Định dạng: `TBC1:` + Base45 của CBOR `[1, child_pass_id (16 byte), qr_version, "YYYY-MM-DD", key_id (8 byte), chữ ký r||s (64 byte)]`, ký ECDSA P-256/SHA-256 bằng khóa ký chứng chỉ của server trên CBOR của 5 phần tử đầu.
- `POST /api/v1/pos/events/sync`: mở rộng hỗ trợ `method = COMPANION` (`companion_of_id`) và `method = CHILD_QR` (`child_pass_id`). Chống khai khống theo `cccd_hash` / `child_pass_id` xuất hiện trên 2 xe cùng lúc và kiểm vượt `CHILD_DAILY_LIMIT`.
  - Kết quả Đỏ mới: `PARENT_SCAN_NOT_FOUND`, `COMPANION_LIMIT_EXCEEDED`, `CHILD_QR_INVALID`, `CHILD_QR_EXPIRED`, `CHILD_QR_LOCKED`, `CHILD_QR_DISABLED`, `CHILD_DAILY_LIMIT`; quét lại cùng mã trẻ em trong chuyến trả `YELLOW` `ALREADY_SCANNED`.
- Nhắc hết hạn HSSV và mã trẻ em (`STUDENT_EXPIRE`, `CHILD_EXPIRE`) được tạo khi khách mở Trang chủ hoặc danh sách thông báo.
- Thông báo thay đổi tuyến, giá ([quy tắc](../04-functions/change-approval.md)): `kind` `ROUTE_CHANGE` | `FARE_CHANGE`; `data`: `change_request_id`, `phase` (`APPROVED` | `EFFECTIVE`), `effective_from`, `audience` (`PASSENGER` | `STAFF`). Đường dẫn `/passenger/*` không trả dòng `audience = STAFF`.
- Loại cờ nghi vấn mới: `CHILD_OVER_LIMIT` (`target_type` `CHILD_PASS` hoặc `USER`), `MANUAL_HIGH` theo tỷ lệ (`evidence.reason = "HIGH_RATIO"`, `total_scans`, `manual_scans`, `cccd_scans`, `percent`, `min_scans`, `max_percent`).

---

## 4. Phần còn lại của Mốc 2 (`BE08`, `BE09`, `BE10`, `FE09`, `FE10`)

Hợp đồng khung để FE09, FE10, BE08–BE10 dùng chung:

### Duyệt thay đổi & Khiếu nại (`BE08`)
| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/admin/change-requests` | `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `ADMIN` | AA2, AB1–AB3, AB10, AB26, AB27 | — |
| GET | `/api/v1/admin/change-requests/meta` | `MANAGER:CENTER_OPS`, `ADMIN` | AB1–AB3, AB10, AB26, AB27 | — |
| POST | `/api/v1/admin/change-requests` | `MANAGER:CENTER_OPS` | AB2, AB3, AB10, AB26, AB27 | `VALIDATION_ERROR`, `DECISION_NO_REQUIRED`, `EFFECTIVE_DATE_INVALID`, `WEEK_CAP_MONDAY_ONLY`, `PENDING_CHANGE_EXISTS`, `SCHEDULED_CHANGE_EXISTS`, `NOT_FOUND` |
| PUT | `/api/v1/admin/change-requests/{id}` | `MANAGER:CENTER_OPS` (chỉ `DRAFT`, người soạn) | AB2, AB3, AB10, AB26, AB27 | `NOT_FOUND`, `INVALID_STATUS`, `FORBIDDEN`, `VALIDATION_ERROR` |
| POST | `/api/v1/admin/change-requests/{id}/submit` | `MANAGER:CENTER_OPS` (chỉ `DRAFT`, người soạn) | AB2, AB3, AB10, AB26, AB27 | `NOT_FOUND`, `INVALID_STATUS`, `PENDING_CHANGE_EXISTS`, `EFFECTIVE_DATE_INVALID`, `WEEK_CAP_MONDAY_ONLY`, `DECISION_NO_REQUIRED`, `VALIDATION_ERROR`, `SCHEDULED_CHANGE_EXISTS` |
| POST | `/api/v1/admin/change-requests/{id}/cancel` | `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` (chỉ `DRAFT`/`PENDING`, người soạn) | AB2, AB3, AB10, AB26, AB27 | `NOT_FOUND`, `INVALID_STATUS`, `FORBIDDEN` |
| GET | `/api/v1/admin/change-requests/{id}` | `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE`, `ADMIN` | AA3, AA9, AA10 | `NOT_FOUND` |
| POST | `/api/v1/admin/change-requests/{id}/approve` | `ADMIN` (`reviewed_by != created_by`) | AA3, AA9, AA10 | `NOT_FOUND`, `SELF_APPROVAL_FORBIDDEN`, `INVALID_STATUS`, `EFFECTIVE_DATE_EXPIRED`, `SOURCE_CHANGED`, `SCHEDULED_CHANGE_EXISTS`, `VALIDATION_ERROR`, `CONCURRENT_MODIFICATION` |
| POST | `/api/v1/admin/change-requests/{id}/reject` | `ADMIN` (bắt buộc `reject_reason`) | AA3, AA9, AA10 | `NOT_FOUND`, `SELF_APPROVAL_FORBIDDEN`, `INVALID_STATUS`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/fare-groups/{id}/versions` | `ADMIN`, `MANAGER:CENTER_OPS` | Giá & chính sách | `NOT_FOUND` |
| GET | `/api/v1/admin/routes/{id}/versions` | `ADMIN`, `MANAGER:CENTER_OPS` | Tuyến xe | `NOT_FOUND` |
| GET | `/api/v1/admin/change-notices` | `ADMIN`, `MANAGER:CENTER_OPS` | Thông báo thay đổi | — |
| GET | `/api/v1/admin/audit-logs` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` | AA8, AA15–AA17 | — |
| GET | `/api/v1/admin/complaints` | `MANAGER:CENTER_CARE`, `ADMIN` | AC9, AC15, AC16 | — |
| GET | `/api/v1/admin/complaints/{id}` | `MANAGER:CENTER_CARE`, `ADMIN` | AC3, AC15, AC16 | `NOT_FOUND` |
| GET | `/api/v1/admin/complaints/{complaint_id}/attachments/{attachment_id}` | `MANAGER:CENTER_CARE`, `ADMIN` | Ảnh minh chứng | `NOT_FOUND` |
| POST | `/api/v1/admin/complaints/{id}/resolve` | `MANAGER:CENTER_CARE` | AC3 | `NOT_FOUND`, `INVALID_STATUS`, `REFUND_EXCEEDS_REMAINING`, `SELF_ACTION_FORBIDDEN`, `VALIDATION_ERROR` |
| PUT | `/api/v1/admin/routes/{route_id}/exit-suspend` | `MANAGER:CENTER_OPS` | AB10 | `NOT_FOUND`, `VALIDATION_ERROR` |

Quy tắc `BE08`:
- `GET /api/v1/admin/change-requests/meta`: trả danh sách hiện hành của `fare_groups` (kèm giá, bậc số trạm; nhóm chưa tới ngày hiệu lực trả giá sắp áp dụng với `valid_from` trong tương lai), `pass_prices`, `time_bands`, `fare_policies`, `routes` (kèm phiên bản hiện hành, `exit_methods_suspended`, `subsidized`), và danh sách bản `PENDING` sắp hiệu lực.
- `POST /api/v1/admin/change-requests`: thân `{ kind, submit?: boolean, target_key, company_id?, after, reason, decision_no?, effective_from? }`.
  - Server tự chụp `before` từ database tại thời điểm soạn (không tin client gửi `before`).
  - `kind`: `FARE`, `POLICY`, `ROUTE`, `COMPANY` (chỉ dựng khung, duyệt chưa áp thay đổi đơn vị — thuộc BE10), `REFUND` (chỉ sinh từ luồng khiếu nại vượt ngưỡng).
  - Thêm nhóm giá: `FARE`, `target_key = fare_group:new:<mã tạm>`, `after = { name, base_fare, bands?: [{ from_stops, to_stops, fare }], subsidized }`. `ROUTE` gán vào nhóm chưa có giá tại `effective_from`: `422 VALIDATION_ERROR`.
  - `FARE` với `target_key` thuộc nhóm giá/tuyến có `subsidized = true` bắt buộc `decision_no` khác rỗng.
  - `POLICY` có `CAP_WEEK_RIDES` hoặc `CAP_WEEK_ENABLED`: `effective_from` bắt buộc là thứ Hai (`weekday == 0`).
  - `effective_from` của `FARE`/`POLICY`/`ROUTE` phải là ngày tương lai (`> today` theo `Asia/Ho_Chi_Minh`).
  - `submit = true` tạo thẳng `PENDING`, chặn nếu đã có yêu cầu `PENDING` sửa chung một mục (`policies:batch` tính theo từng khóa; trả `409 PENDING_CHANGE_EXISTS`).
  - `after` và `target_key` được kiểm ngay khi soạn, sửa, gửi (`422 VALIDATION_ERROR`).
  - Mục đã có bản lên lịch từ ngày `>= effective_from`: `409 SCHEDULED_CHANGE_EXISTS`, kiểm khi gửi và khi duyệt.
- `POST .../approve`: khóa dòng `FOR UPDATE`, kiểm `status = 'PENDING'`, `reviewed_by != created_by`, chưa quá ngày hiệu lực (`effective_from > today`), so sánh `before` hiện hành với `before` đã chụp (khác thì `409 SOURCE_CHANGED`), rồi ghi bản mới `valid_from = effective_from` và đóng `valid_to = effective_from - 1 ngày` của bản cũ trong **cùng một giao dịch**; ghi `AuditLogs`.
  - Với `REFUND`: khóa ví khách trước (`FOR UPDATE`), kiểm còn được hoàn từ `v_ride_fares` (`fare - complaint_refunded`), ghi bút toán `COMPLAINT_REFUND` idempotent (`complaint:{complaint_id}:scan:{scan_id}`, trừ nợ trước), cập nhật `complaints.status = 'ACCEPTED'`, gửi thông báo khách.
- `PUT /api/v1/admin/routes/{route_id}/exit-suspend`: thân `{ suspended: ("APP" | "READER")[], reason }`. Quản lý Trung tâm chỉ được **tắt** thêm (không tự bật lại cách đang bị tắt); bật lại phải đi qua `ChangeRequests` `ROUTE`. Ghi `AuditLogs`.
- **Ảnh đính kèm** (khiếu nại, đơn xin nghỉ, yêu cầu hỗ trợ và tin nhắn): thân có thêm `images_base64?: string[]`, tối đa 5 ảnh, mỗi ảnh 5 MB, tổng 7 MB mỗi lần gửi; JPEG, PNG, WebP. Lỗi: `ATTACHMENT_INVALID_DATA`, `ATTACHMENT_INVALID_TYPE`, `ATTACHMENT_TOO_LARGE`, `ATTACHMENT_LIMIT_EXCEEDED`.
- `POST /api/v1/passenger/complaints`: thân `{ scan_ids: string[], reason, description? }`. Chỉ lượt của chính khách, trong 30 ngày, mỗi lượt tối đa một khiếu nại đang mở (`OPEN`/`WAITING_ADMIN`). Lý do: `DOUBLE_CHARGE`, `WRONG_FARE`, `NO_EXIT_REFUND`, `NOT_MY_TRIP`, `OTHER`.
- `GET /api/v1/admin/complaints/{id}`: trả chi tiết khiếu nại, thông tin khách (SĐT đã che), lượt gốc kèm `v_ride_fares` (`fare`, `complaint_refunded`, `refundable`), các lượt cùng ngày của khách, sự kiện POS liên quan, tổng hoàn 30 ngày và ngưỡng `REFUND_APPROVAL_LIMIT`.
- `POST /api/v1/admin/complaints/{id}/resolve`: thân `{ decision: "ACCEPTED" | "REJECTED", refund_amount?, reply? }`.
  - `REJECTED`: bắt buộc `reply` (lý do), đóng khiếu nại, gửi thông báo khách.
  - `ACCEPTED`: khóa ví khách (`FOR UPDATE`) để hai yêu cầu đồng thời không lách ngưỡng `REFUND_APPROVAL_LIMIT`; kiểm `0 < refund_amount <= tổng (v_ride_fares.fare - v_ride_fares.complaint_refunded)`; tính tổng `COMPLAINT_REFUND` + các `ChangeRequests` `REFUND` đang `PENDING` trong 30 ngày qua:
    - Nếu tổng sau khi cộng lần này `<= REFUND_APPROVAL_LIMIT`: ghi bút toán `COMPLAINT_REFUND` (trừ nợ trước, idempotent theo từng lượt), cập nhật `ACCEPTED`, gửi thông báo.
    - Nếu vượt ngưỡng: **chưa ghi sổ cái**, đặt `WAITING_ADMIN`, tạo `ChangeRequests` (`kind = 'REFUND'`, `status = 'PENDING'`, `complaint_id`). Admin duyệt mới ghi sổ cái.
- `GET /api/v1/admin/audit-logs`: lọc theo `entity`, `actor_id`, `from`, `to`, phân trang cursor/limit (cursor là chuỗi mờ, sai dạng trả `422`; áp cho cả danh sách yêu cầu thay đổi và khiếu nại); tự động che các trường nhạy cảm (`password`, `password_hash`, `token`, `secret`, `hmac_key`, `otp`, `code_hash`, `private_key`, `cccd_number`).
- Yêu cầu `kind = COMPANY` ở `GET /api/v1/admin/change-requests` và `GET /api/v1/admin/change-requests/{id}` trả thêm `company_change` (không đổi `before`/`after` đang lưu): `{action: "NEW_COMPANY" | "ADD_CONTRACT" | "ROUTE_TRANSFER" | "REOPEN" | "TERMINATE", company?, from_company?, to_company?, route?, routes?}` kèm tên tuyến (`id`, `ref`, `name`) và tên đơn vị (`id`, `name`).

### Tài khoản nhận tiền nạp ví
| Phương thức | Đường dẫn | Vai trò | Màn | Mã lỗi |
|---|---|---|---|---|
| GET | `/api/v1/admin/payee-account` | `MANAGER:CENTER_OPS`, `ADMIN` | Tài khoản nhận tiền | — |
| POST | `/api/v1/admin/payee-account/preview` | `MANAGER:CENTER_OPS`, `ADMIN` | Tài khoản nhận tiền | `VALIDATION_ERROR` |

- `GET` trả `{current, pending_request_id, banks[{bin, name}]}`; `current` là `null` khi chưa có tài khoản.
- `preview` nhận `{bank_bin, account_number, account_name}`, trả `{qr_payload}` (10.000đ, nội dung `TBXEMTHU`).
- Đổi tài khoản: yêu cầu thay đổi `kind=PAYEE`, `target_key=payee:VIETQR`, `after` như thân `preview`, không có `effective_from`.

### Lịch chạy, điều độ, nghỉ, lương, hỗ trợ & độ đông (`BE09`, `FE10`)

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/admin/timetables` | `MANAGER:CENTER_OPS`, `ADMIN`, `MANAGER:COMPANY` | AB4, AB11, AB12, AD9 | — |
| POST | `/api/v1/admin/timetables` | `MANAGER:CENTER_OPS` | AB4, AB11, AB12 | `EFFECTIVE_DATE_INVALID`, `TIMETABLE_EXISTS`, `VALIDATION_ERROR`, `NOT_FOUND` |
| GET | `/api/v1/admin/timetables/{id}/trips` | `MANAGER:CENTER_OPS`, `ADMIN`, `MANAGER:COMPANY` | AB4, AD9 | `NOT_FOUND` |
| POST | `/api/v1/admin/timetables/{id}/generate-trips` | `MANAGER:CENTER_OPS` | AB4 | `NOT_FOUND`, `VALIDATION_ERROR` |
| PATCH | `/api/v1/admin/timetables/{id}` | `MANAGER:CENTER_OPS` | AB4 | `NOT_FOUND`, `TIMETABLE_ACTIVE`, `TIMETABLE_IN_USE`, `EFFECTIVE_DATE_INVALID`, `TIMETABLE_EXISTS`, `VALIDATION_ERROR` |
| DELETE | `/api/v1/admin/timetables/{id}` | `MANAGER:CENTER_OPS` | AB4 | `NOT_FOUND`, `TIMETABLE_ACTIVE`, `TIMETABLE_IN_USE` |
| POST | `/api/v1/admin/timetables/import-csv` | `MANAGER:CENTER_OPS` | AB4 | `VALIDATION_ERROR`, `CSV_IMPORT_INVALID`, `EFFECTIVE_DATE_INVALID`, `TIMETABLE_EXISTS`, `NOT_FOUND` |
| POST | `/api/v1/admin/assignments/generate-shifts` | `MANAGER:COMPANY` | AD9 | `NOT_FOUND`, `CONTRACT_ROUTE_FORBIDDEN`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/assignments/{id}/trips` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD1, AD9 | `NOT_FOUND` |
| POST | `/api/v1/admin/assignments/{id}/trips` | `MANAGER:COMPANY` | AD1, AD9 | `NOT_FOUND`, `SHIFT_ALREADY_OPEN`, `SHIFT_OVERLAP`, `VALIDATION_ERROR` |
| PUT | `/api/v1/admin/assignments/{id}/assign` | `MANAGER:COMPANY` | AD2, AD9 | `NOT_FOUND`, `SHIFT_ALREADY_OPEN`, `SHIFT_OVERLAP`, `INVALID_ROLE`, `STAFF_ON_LEAVE`, `VEHICLE_BADGE_EXPIRED`, `CONTRACT_ROUTE_FORBIDDEN`, `SOFT_CONSTRAINT_WARNING` |
| GET | `/api/v1/admin/company/routes` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD1, AD2, AD9 | — |
| GET | `/api/v1/admin/dashboard/company-attention` | `MANAGER:COMPANY` | Tổng quan đơn vị | — |
| GET | `/api/v1/admin/dispatch/today` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD1, AB6, AB13, AB17 | — |
| POST | `/api/v1/admin/dispatch/{id}/mark-absent` | `MANAGER:COMPANY` | AD1 | `NOT_FOUND`, `SHIFT_ALREADY_OPEN` |
| POST | `/api/v1/admin/dispatch/{id}/unmark-absent` | `MANAGER:COMPANY` | AD1 | `NOT_FOUND`, `INVALID_STATUS`, `STAFF_ON_LEAVE`, `SHIFT_OVERLAP` |
| GET | `/api/v1/admin/dispatch/{id}/replacements` | `MANAGER:COMPANY` | AD1 | `NOT_FOUND` |
| POST | `/api/v1/admin/dispatch/{id}/replace` | `MANAGER:COMPANY` | AD1 | `NOT_FOUND`, `SHIFT_ALREADY_OPEN`, `SHIFT_OVERLAP`, `INVALID_ROLE`, `STAFF_ON_LEAVE`, `SOFT_CONSTRAINT_WARNING` |
| POST | `/api/v1/admin/dispatch/{id}/swap-vehicle` | `MANAGER:COMPANY` | AD1 | `NOT_FOUND`, `ASSIGNMENT_NOT_CHANGEABLE`, `VEHICLE_BADGE_EXPIRED`, `VEHICLE_BUSY`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/absences` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD3 | — |
| GET | `/api/v1/admin/absences/{absence_id}/attachments/{attachment_id}` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | Ảnh đơn nghỉ | `NOT_FOUND` |
| POST | `/api/v1/admin/absences/{id}/review` | `MANAGER:COMPANY` | AD3 | `NOT_FOUND`, `INVALID_STATUS`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/pay-rates` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD4, AD10 | — |
| POST | `/api/v1/admin/pay-rates` | `MANAGER:COMPANY` | AD10 | `VALIDATION_ERROR`, `PAY_RATE_BACKDATED` |
| GET | `/api/v1/admin/pay-bonus-rules` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD10 | — |
| POST | `/api/v1/admin/pay-bonus-rules` | `MANAGER:COMPANY` | AD10 | `VALIDATION_ERROR`, `BONUS_RULE_BACKDATED` |
| POST | `/api/v1/admin/pay-bonus-rules/{id}/close` | `MANAGER:COMPANY` | AD10 | `NOT_FOUND`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/pay-adjustments` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD4, AD10 | — |
| POST | `/api/v1/admin/pay-adjustments` | `MANAGER:COMPANY` | AD4, AD10 | `NOT_FOUND`, `VALIDATION_ERROR`, `REASON_REQUIRED`, `ADJUSTMENT_MONTH_OUT_OF_RANGE`, `CORRECTION_TARGET_INVALID`, `CORRECTION_EXCEEDS_ORIGINAL` |
| POST | `/api/v1/admin/pay-adjustments/{id}/review` | `MANAGER:COMPANY` | AD4, AD10 | `NOT_FOUND`, `SELF_APPROVAL_FORBIDDEN`, `INVALID_STATUS`, `REASON_REQUIRED`, `CORRECTION_TARGET_INVALID`, `CORRECTION_EXCEEDS_ORIGINAL` |
| POST | `/api/v1/admin/pay-adjustments/{id}/withdraw` | `MANAGER:COMPANY` | AD4, AD10 | `NOT_FOUND`, `FORBIDDEN`, `INVALID_STATUS` |
| POST | `/api/v1/admin/pay-adjustments/{id}/void` | `MANAGER:COMPANY` | AD4, AD10 | `NOT_FOUND`, `SELF_APPROVAL_FORBIDDEN`, `ALREADY_VOIDED`, `INVALID_STATUS`, `REASON_REQUIRED` |
| GET | `/api/v1/admin/payroll/preview` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN` | AD4, AD10 | `VALIDATION_ERROR` |
| GET | `/api/v1/admin/ops-settings` | `MANAGER:CENTER_OPS`, `ADMIN`, `MANAGER:COMPANY` | AB3 | — |
| PUT | `/api/v1/admin/ops-settings` | `MANAGER:CENTER_OPS` | AB3 | `VALIDATION_ERROR` |
| GET | `/api/v1/admin/support-tickets` | `IT`, `MANAGER:COMPANY`, `ADMIN` | AF1, AF7, AE5, AE9 | — |
| POST | `/api/v1/admin/support-tickets` | `MANAGER:COMPANY`, `IT` (đơn vị mình) | AE5 | `VALIDATION_ERROR`, `NOT_FOUND`, `IT_ROLE_LIMIT`, `SELF_ACTION_FORBIDDEN` |
| GET | `/api/v1/admin/support-tickets/{id}` | `IT`, `MANAGER:COMPANY`, `ADMIN` | AF2 | `NOT_FOUND` |
| GET | `/api/v1/admin/support-tickets/{ticket_id}/attachments/{attachment_id}` | `IT`, `MANAGER:COMPANY`, `MANAGER:CENTER_CARE` (yêu cầu do Trung tâm mở), `ADMIN` | Ảnh yêu cầu | `NOT_FOUND` |
| POST | `/api/v1/admin/support-tickets/{id}/update` | `IT`, `MANAGER:COMPANY` | AF2 | `NOT_FOUND`, `INVALID_STATUS`, `FORBIDDEN`, `VALIDATION_ERROR`, `PHONE_INVALID`, `PHONE_CHANGE_EXISTS` |
| POST | `/api/v1/admin/support-tickets/{id}/actions` | `IT` | AF2 | `NOT_FOUND`, `INVALID_STATUS`, `USER_NOT_LOCKED`, `DEVICE_NOT_PENDING`, `ENROLLMENT_EXPIRED`, `DEVICE_ALREADY_REVOKED`, `REASON_REQUIRED` |
| GET | `/api/v1/admin/users/{user_id}/login-history` | `IT`, `MANAGER:COMPANY` | AF5, AD5 | `NOT_FOUND` |
| GET | `/api/v1/admin/reports/schedule-adherence` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:COMPANY` | AA11, AC11, AE10 | — |
| GET | `/api/v1/admin/reports/schedule-adherence/export` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:COMPANY` | AA11, AC11, AE10 | — |
| GET | `/api/v1/admin/reports/offline-sync` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:COMPANY` | AA14, AC14, AE13 | — |
| GET | `/api/v1/admin/reports/offline-sync/export` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:COMPANY` | AA14, AC14, AE13 | — |
| GET | `/api/v1/admin/reports/complaints` | `ADMIN`, `MANAGER:CENTER_CARE` | Báo cáo | `VALIDATION_ERROR` |
| GET | `/api/v1/admin/reports/complaints/export` | `ADMIN`, `MANAGER:CENTER_CARE` | Báo cáo | `VALIDATION_ERROR` |
| GET | `/api/v1/admin/reports/service-quality` | `ADMIN`, `MANAGER:CENTER_OPS` | Báo cáo | `VALIDATION_ERROR` |
| GET | `/api/v1/admin/reports/service-quality/export` | `ADMIN`, `MANAGER:CENTER_OPS` | Báo cáo | `VALIDATION_ERROR` |

Quy tắc `BE09`:
- `POST /api/v1/admin/assignments/generate-shifts`: thân `{ route_id, work_date, num_vehicles, vehicle_plates?, shift_hours? }`. Chia toàn bộ `PlannedTrips` của tuyến theo `day_type` của `work_date` thành `num_vehicles` ca; mỗi chuyến dự kiến thuộc đúng 1 ca trong ngày; chạy lại không nhân đôi (nếu đã sinh ca chưa mở cùng tuyến/ngày thì trả danh sách hiện có với `idempotent: true`).
- `PUT /api/v1/admin/assignments/{id}/assign`, `POST /api/v1/admin/assignments`, `POST /api/v1/admin/dispatch/{id}/replace` (và `POST /api/v1/admin/assignments/{id}/trips` khi ca đích đã gán người hoặc là ca tài xế): khóa nhân viên đích `FOR UPDATE` trước khi kiểm trùng giờ (hỗ trợ cả ca vắt qua nửa đêm `end_at` sang ngày hôm sau); kiểm sai vai trò, đơn nghỉ `APPROVED`, xe hết hạn phù hiệu, ngày ngoài hợp đồng `ContractRoutes` → lỗi cứng (409/422, không lưu). Vượt `MAX_WORK_HOURS_DAY` (mặc định 10), `MAX_WORK_HOURS_WEEK` (mặc định 48, thứ Hai–Chủ nhật giờ VN), nghỉ giữa ca `< MIN_REST_HOURS` (mặc định 12), hoặc tài xế (`duty = DRIVER`) vượt `MAX_DRIVING_CONTINUOUS_HOURS` (mặc định 4, tính từ chuyến dự kiến với khoảng nghỉ dưới 15 phút tính là liên tục) → trả `422 SOFT_CONSTRAINT_WARNING` kèm chi tiết ngưỡng vượt; gửi lại kèm `override_reason` khác rỗng thì lưu và ghi `AuditLogs`. Chia ca tự động (`POST /api/v1/admin/assignments/generate-shifts`) không tự vượt `MAX_WORK_HOURS_DAY` và (với tài xế) `MAX_DRIVING_CONTINUOUS_HOURS`.
- `IT` không gọi được API phân ca, điều độ, đối soát, lương (`403 FORBIDDEN`); `IT` đơn vị A chỉ thấy yêu cầu hỗ trợ, nhân viên, máy của đơn vị A.
- `GET /api/v1/admin/reports/offline-sync`: lọc giống `query_offline_rows` (chỉ `tap = 'ON'`, `pos_result = 'GREEN'`, bỏ `VEHICLE_TRANSFER`, bỏ vé lẻ `CASH` của ca chưa nhận tiền).
- `GET /api/v1/admin/reports/schedule-adherence`: chuyến chưa quá giờ chạy cộng `TRIP_MATCH_MINUTES` (giờ Việt Nam) không tính là bỏ chuyến và không đưa vào mẫu số; nếu đã chạy thì vẫn tính. Chuyến đã gắn lịch (`planned_trip_id`) chỉ ghép với lịch đó trong đúng ngày; còn lại ghép theo giờ gần nhất.
- `GET /api/v1/admin/reports/schedule-adherence/export`, `offline-sync/export`, `counter-collections/export`, `complaints/export`, `service-quality/export`: xuất file `.xlsx` cùng quyền và phạm vi đơn vị với API xem.
- `GET /api/v1/admin/reports/complaints`: thống kê khiếu nại và tiền hoàn theo lý do (`from_date`, `to_date`), không trả thông tin cá nhân.
- `GET /api/v1/admin/reports/service-quality`: số lượng phản ánh theo từng loại, số chưa trả lời và số lượt nghi vấn đã kết luận vi phạm theo đơn vị và tuyến (`from_date`, `to_date`, `company_id?`); tuyệt đối không trả mã, nội dung hay thông tin người gửi.
- `GET /api/v1/passenger/public/stops`: `{ stops: [{ name, lat, lng }], routes: { <route_id>: [chỉ số trong stops] } }`, trạm đang hiệu lực của mọi tuyến, cả hai chiều. App tải một lần mỗi ngày để tìm theo tên trạm và xếp tuyến gần khách **ngay trên máy**, không gửi vị trí khách lên server.
- Độ đông (`GET /api/v1/passenger/public/routes/{route_id}/crowding`): tính từ `trip_occupancy` chuyến đang chạy của tuyến chia cho sức chứa (`vehicles.seats` hoặc `CROWDING_DEFAULT_SEATS`, dự phòng `50`), so ngưỡng `CROWDING_LOW_PCT` (`< 40%` Vắng) / `CROWDING_HIGH_PCT` (`<= 75%` Vừa, `> 75%` Đông), kết hợp đánh giá `trip_ratings` gần đây.

### Đơn vị vận tải, hợp đồng & xe (`BE10`, `FE10`)

Theo [company-onboarding](../04-functions/company-onboarding.md): **không có** API tạo thẳng đơn vị hay đặt tay trạng thái `ACTIVE`. Lập hồ sơ mới, thêm hợp đồng/giao tuyến, mở lại (`REOPEN`), và chấm dứt (`TERMINATE`) đều đi qua `ChangeRequests` `kind = COMPANY` và do `ADMIN` duyệt (`reviewed_by != created_by`). Trạng thái `ACTIVE` lần đầu do server tự chuyển khi đủ điều kiện.

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| GET | `/api/v1/admin/companies` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` | AB21 | — |
| GET | `/api/v1/admin/companies/{id}` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:COMPANY` (đơn vị mình) | AB24, AA20 | `NOT_FOUND`, `FORBIDDEN` |
| POST | `/api/v1/admin/companies/{id}/suspend` | `MANAGER:CENTER_OPS` | AB25 | `NOT_FOUND`, `INVALID_STATUS`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/companies/{id}/contracts` | `ADMIN`, `MANAGER:CENTER_OPS`, `MANAGER:COMPANY` (đơn vị mình) | AB24 | `NOT_FOUND`, `FORBIDDEN` |
| GET | `/api/v1/admin/vehicles` | `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `ADMIN`, `IT` (đơn vị mình) | AD13, AB6–AB20 | — |
| POST | `/api/v1/admin/vehicles` | `MANAGER:COMPANY` | AD14, AD15 | `PLATE_ALREADY_EXISTS`, `VALIDATION_ERROR` |
| PATCH | `/api/v1/admin/vehicles/{id}` | `MANAGER:COMPANY` | AD14, AD16 (`reason` bắt buộc khi chuyển `INACTIVE`) | `NOT_FOUND`, `FORBIDDEN`, `VALIDATION_ERROR`, `REASON_REQUIRED` |

Quy tắc `BE10` và `ChangeRequests` `kind = COMPANY`:
- `target_key = "company:new:<business_code>"`: `after` gồm `{ name, business_code, address, legal_representative, license_no, license_issued_at, license_issuer, has_bus_type: true, license_document_url?, contract: { contract_no, award_type, decision_no, starts_on, ends_on, route_ids: string[] } }`. Kiểm trùng `business_code`/`license_no`, bắt buộc `has_bus_type = true`, kiểm không chồng ngày với `ContractRoutes` khác trên cùng tuyến (chặn cả khi hai yêu cầu duyệt đồng thời). Duyệt → tạo `transport_companies` (`PENDING`), `company_contracts`, `contract_routes`.
- `target_key = "company:<id>:contract"`: thêm hợp đồng mới & giao tuyến; kiểm chồng ngày đồng thời.
- `target_key = "company:<id>:reopen"`: mở lại đơn vị đang `SUSPENDED` → duyệt chuyển `ACTIVE` (nếu đủ điều kiện) hoặc `PENDING`.
- `target_key = "company:<id>:terminate"`: chấm dứt đơn vị → kiểm không còn tuyến đang khai thác, không còn ca chưa đối soát, không còn máy có lượt chưa gửi (trừ khi có `lost_device_reason`). Duyệt → chuyển `TERMINATED`, khóa quản lý/IT, thu hồi máy, gỡ vai nhân viên; giữ nguyên dữ liệu lịch sử & ví cá nhân.
- `POST /api/v1/admin/companies/{id}/suspend`: Quản lý Trung tâm tạm ngừng ngay (bắt buộc `reason`), ghi `AuditLogs`, gửi thông báo `ADMIN`.
- Tự chuyển `PENDING → ACTIVE`: khi hợp đồng tới `starts_on`, có >= 2 `MANAGER:COMPANY` và >= 1 `IT` đã đăng nhập (có phiên trong `sessions`), và >= 1 xe `ACTIVE` còn hạn phù hiệu (`badge_expires_on >= today`). Chạy định kỳ trong scheduler và ngay khi đăng nhập / thêm xe.
- Phạm vi tuyến theo ngày: phân ca kiểm `ContractRoutes` tại `work_date`; đơn vị `PENDING` đã có xe còn phù hiệu được phân ca trước trong `starts_on..ends_on`, nhưng gọi mở ca bị `403 COMPANY_NOT_ACTIVE`. Đơn vị `SUSPENDED`/`TERMINATED` cũng bị `403 COMPANY_NOT_ACTIVE` khi mở ca mới, nhưng ca đã mở vẫn đồng bộ, nộp tiền và đối soát bình thường.
- Số liệu khi đổi đơn vị chạy tuyến: mọi báo cáo, tổng hợp, chi tiết ca/lượt lọc theo `shifts.company_id`, không theo `routes.company_id` hiện tại.

---

## 5. Mốc 3 (`BE11`, `BE12`, `FE11`, `FE12`)

### App Quầy (`mobile/counter`, `BE11`, `FE11`)

Mọi endpoint nghiệp vụ quầy (trừ `auth/login`, `shifts/open`, `reports/counter-collections`) bắt buộc đủ ba điều kiện: vai trò `CASHIER` (`client = counter`), máy `COUNTER` đã duyệt (`ACTIVE`), và ca `CASHIER` đang `OPEN` trên đúng máy đó (`403 FORBIDDEN` / `403 DEVICE_REVOKED` / `409 SHIFT_NOT_OPEN`). Thu ngân không được thao tác trên tài khoản của chính mình (`403 SELF_ACTION_FORBIDDEN`). Mọi thao tác tiền bắt buộc header `Idempotency-Key` và gắn `shift_id`; `cash_collected` không bao giờ âm (khóa dòng ca `FOR UPDATE`).

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/counter/devices/challenge` | Công khai (khóa công khai máy `COUNTER`) | U1 | `VALIDATION_ERROR` |
| POST | `/api/v1/counter/auth/login` | `CASHIER` hoặc `IT` chuẩn bị máy (chữ ký ECDSA trên nonce từ `/counter/devices/challenge`; máy mới của thu ngân cần có ca hôm nay, tạo `PENDING` kèm mã ghép, không trả token; IT thì máy `ACTIVE` ngay, `status = PREPARED`, không có token) | U1, U2, U7, U8 | `INVALID_CREDENTIALS`, `DEVICE_PROOF_INVALID`, `NO_SHIFT_TODAY`, `DEVICE_REJECTED`, `DEVICE_REVOKED`, `DEVICE_KIND_MISMATCH`, `COMPANY_MISMATCH`, `CLIENT_ROLE_MISMATCH`, `COMPANY_NOT_ACTIVE` |
| GET | `/api/v1/counter/shifts/current` | `CASHIER` | U3, U4, W1 | — |
| POST | `/api/v1/counter/shifts/open` | `CASHIER` (phải có phân ca hôm nay `PUBLISHED`/`DRAFT`) | U3 | `NO_ASSIGNMENT_TODAY`, `SHIFT_ALREADY_OPEN`, `DEVICE_NOT_ACTIVE`, `COMPANY_NOT_ACTIVE`, `VALIDATION_ERROR` |
| POST | `/api/v1/counter/shifts/{id}/close` | `CASHIER` | U5, U6 | `NOT_FOUND`, `SHIFT_NOT_OPEN`, `FORBIDDEN` |
| GET | `/api/v1/counter/shifts/pending-handover` | `CASHIER` | X1 | — |
| POST | `/api/v1/counter/shifts/{id}/receive-cash` | `CASHIER` | X2, X3 | `NOT_FOUND`, `SHIFT_NOT_CLOSED`, `SELF_RECEIVE_FORBIDDEN`, `SHIFT_NOT_OPEN`, `IDEMPOTENCY_KEY_REUSED` |
| POST | `/api/v1/counter/customers/otp/request` | `CASHIER` | V1, W2, W3 | `SELF_ACTION_FORBIDDEN`, `OTP_RATE_LIMITED`, `VALIDATION_ERROR` |
| POST | `/api/v1/counter/customers/otp/verify` | `CASHIER` | V1, W2, W3 | `INVALID_OTP`, `OTP_EXPIRED`, `OTP_MAX_ATTEMPTS` |
| POST | `/api/v1/counter/customers/lookup` | `CASHIER` | V4, V5, V6, V7 | `REASON_REQUIRED`, `SELF_ACTION_FORBIDDEN`, `OTP_REQUIRED`, `QR_INVALID`, `QR_EXPIRED`, `DEVICE_CERT_REVOKED`, `NOT_FOUND` |
| POST | `/api/v1/counter/wallet/topup-suggestions` | `CASHIER` | V2 | `NOT_FOUND`, `SELF_ACTION_FORBIDDEN` |
| POST | `/api/v1/counter/wallet/cash-topup` | `CASHIER` | V2, V3 | `IDEMPOTENCY_KEY_REQUIRED`, `MINIMUM_AMOUNT`, `SELF_ACTION_FORBIDDEN`, `NOT_FOUND` |
| POST | `/api/v1/counter/cards/issue-quote` | `CASHIER` (chỉ đọc: số phải thu khi làm thẻ `{deposit_amount, initial_topup, total_due, min_topup, topup_options}`) | W1, W2, W3 | `MINIMUM_AMOUNT` |
| POST | `/api/v1/counter/cards/issue` | `CASHIER` (tiền cọc lấy từ `fare_policies.CARD_DEPOSIT`; nạp kèm dùng chung `cash-topup`, `MIN_TOPUP`, trừ nợ trước) | W1, W2 | `IDEMPOTENCY_KEY_REQUIRED`, `CARD_UID_EXISTS`, `MINIMUM_AMOUNT`, `SELF_ACTION_FORBIDDEN`, `OTP_REQUIRED` |
| POST | `/api/v1/counter/cards/{id}/report-lost` | `CASHIER` | W3 | `NOT_FOUND`, `OTP_REQUIRED`, `CARD_NOT_ACTIVE`, `SELF_ACTION_FORBIDDEN`, `CCCD_NOT_MATCHED`, `VALIDATION_ERROR` |
| POST | `/api/v1/counter/cards/{id}/reissue` | `CASHIER` (bắt buộc OTP `REPORT_LOST`, thẻ cũ `LOCKED`, mỗi thẻ mất làm lại 1 lần) | W3 | `IDEMPOTENCY_KEY_REQUIRED`, `OTP_REQUIRED`, `CARD_NOT_LOCKED`, `CARD_ALREADY_REISSUED`, `CARD_UID_EXISTS`, `NOT_FOUND`, `SELF_ACTION_FORBIDDEN` |
| POST | `/api/v1/counter/cards/{id}/replace` | `CASHIER` | W4 | `IDEMPOTENCY_KEY_REQUIRED`, `CARD_UID_EXISTS`, `OTP_REQUIRED`, `REASON_REQUIRED`, `SELF_ACTION_FORBIDDEN` |
| GET | `/api/v1/counter/cards/{id}/return-preview` | `CASHIER` (chỉ đọc, không ghi gì; trả số chi & số giữ lại trong ví) | W4, W5 | `NOT_FOUND`, `MANAGED_CARD_RETURN_FORBIDDEN`, `CARD_NOT_ACTIVE`, `SELF_ACTION_FORBIDDEN` |
| POST | `/api/v1/counter/cards/{id}/return` | `CASHIER` (tính lại trong khóa giao dịch; truyền `expected_total_paid_out`/`expected_kept_in_wallet` lệch thì trả 409 bắt xác nhận lại) | W4, W5 | `IDEMPOTENCY_KEY_REQUIRED`, `CONSENT_REQUIRED`, `MANAGED_CARD_RETURN_FORBIDDEN`, `INSUFFICIENT_SHIFT_CASH`, `CARD_NOT_ACTIVE`, `RETURN_PREVIEW_CHANGED`, `SELF_ACTION_FORBIDDEN` |
| POST | `/api/v1/counter/concession-applications` | `CASHIER` (gọi lại BE13 `submit_application`) | V6 | `SELF_ACTION_FORBIDDEN`, `NOT_FOUND`, `APPLICATION_PENDING`, `VALIDATION_ERROR` |
| POST | `/api/v1/counter/elderly/verify-cccd` | `CASHIER` (băm HMAC `cccd_hash_key`, kiểm `ELDERLY_MIN_AGE`, chặn trùng CCCD) | W1, V6 | `SELF_ACTION_FORBIDDEN`, `NOT_FOUND`, `CCCD_ALREADY_USED`, `AGE_NOT_ELIGIBLE` |
| POST | `/api/v1/counter/complaints` | `CASHIER` (kiểm lượt thuộc khách, 30 ngày, không trùng khiếu nại đang mở) | V7 | `SELF_ACTION_FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/reports/counter-collections` | `ADMIN`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY` | AA11, AC11, AE10 | — |
| GET | `/api/v1/admin/reports/counter-collections/export` | `ADMIN`, `MANAGER:CENTER_CARE`, `MANAGER:COMPANY` | AA11, AC11, AE10 | — |

Quy tắc App Quầy:
- **Gửi lại** (nạp tiền, phát, làm lại, đổi, trả thẻ, nhận bàn giao): cùng `Idempotency-Key` và cùng nội dung trả đúng mọi trường của lần đầu, thêm `idempotent = true`; khóa đã dùng cho người, thao tác hoặc nội dung khác trả `409 IDEMPOTENCY_KEY_REUSED`. Kết quả lần đầu lưu ở `audit_logs` (`action = COUNTER_IDEMPOTENCY`). `report-lost` nhận đúng một trong `otp_challenge_id` hoặc `cccd_number` (12 số); gửi lại với cùng mã OTP đã khóa đúng thẻ đó, hoặc CCCD khớp mà thẻ đã khóa vì báo mất, thì trả lại kết quả.
- `receive-cash`: App Quầy luôn gửi `Idempotency-Key`; server hiện vẫn nhận yêu cầu thiếu khóa (không trả lại được kết quả cũ, ca đã nhận trả `SHIFT_NOT_CLOSED`).
- **Nạp tiền chỉ biết số điện thoại:** `topup-suggestions` và `cash-topup` chỉ trả số dư, nợ, trừ nợ khi có `card_uid` đang `ACTIVE` của đúng ví, hoặc `otp_challenge_id` đã xác nhận của số đó; nếu không thì `limited_view = true`. `topup-suggestions` nhận thêm `amount` để trả `preview_debt_repaid`, `preview_balance_after`.
- `GET shifts/current`: có ca thì kèm `counter_location` và `breakdown` (thu chi của chính ca đó, màn kết ca); chưa mở ca thì kèm `assignment` hôm nay.
- `elderly/verify-cccd` nhận `preview = true`: chỉ trả tuổi, năm sinh để thu ngân xem, không ghi gì.
- `GET /api/v1/counter/shifts/pending-handover` và `POST /api/v1/counter/shifts/{id}/close`: **không** trả `cash_collected`, `expected_cash` hay `ticket_count` trước khi người nhận nhập số đếm được (`cash_received`).
- `POST /api/v1/counter/customers/lookup`: bắt buộc `reason` (`TOPUP`, `CARD_ISSUE_REPLACE`, `REPORT_LOST`, `CARD_RETURN`, `CONCESSION`, `COMPLAINT`); luôn ghi `AuditLogs` kể cả khi không tìm thấy. Hỗ trợ thêm trường tùy chọn `qr` (QR động `TB1:` xác thực bằng `verify_dynamic_qr` và kiểm thu hồi thiết bị, không tạo lượt đi và không lưu chuỗi QR thô trong nhật ký). `recent_trips` (chỉ khi `COMPLAINT`) có `fare_paid` là số thực trả theo sổ cái, `fare_charged` là giá lúc lên, `exit_stop_seq` nếu đã ghép lượt xuống (`NOT_FOUND`). OTP phải có mục đích `LOOKUP` hoặc đúng nghiệp vụ của lý do (`REPORT_LOST`; `CARD_ISSUE_REPLACE`: `CARD_ISSUE`, `REPLACE_CARD`, `REPORT_LOST`); mỗi mã dùng một lần cho mỗi thao tác (`OTP_USED`). `recent_trips` (tối đa 20 chuyến) chỉ trả khi `reason = "COMPLAINT"`.
- `POST /api/v1/counter/cards/{id}/return`: `payout = min(refundable_total, CARD_CASH_REFUND_LIMIT, shift_cash)`, ưu tiên hoàn cọc trước rồi tới số dư; phần chưa chi ở nguyên trong ví. Nếu `card_damaged = false` và `shift_cash < deposit_amount` → từ chối `409 INSUFFICIENT_SHIFT_CASH` (chưa nhận thẻ).
- `POST /api/v1/counter/cards/{id}/replace`: đổi thẻ lỗi miễn phí, không ghi bút toán tiền, chuyển `deposit_amount` sang thẻ mới, thẻ cũ sang `RETURNED` + blacklist `REPLACED`, ghi `AuditLogs`.
- `POST /api/v1/counter/shifts/{id}/receive-cash`: dùng được cho cả bàn giao ca POS và bàn giao ca quầy trước sang ca quầy sau; người nhận khác người nộp; ca đóng cưỡng bức hoặc máy có cờ nghi vấn chưa kết luận luôn sang `DISCREPANCY`.

### Đầu đọc cửa ra (`EXIT_READER`, `BE11`, `FE11`)

Token đầu đọc có `client = exit_reader` (chỉ gắn với máy, không có `user_id` nhân viên), bị từ chối `403 FORBIDDEN` khi gọi bất kỳ API ca, bán vé, quầy, admin hoặc `/api/v1/staff/*`. Mỗi xe tối đa 1 đầu đọc `ACTIVE` (ràng buộc DB `uq_devices_active_exit_reader_plate`).

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| PUT | `/api/v1/admin/devices/{device_id}/assign-vehicle` | `IT` (cùng đơn vị; xe phải tồn tại và `ACTIVE`) | AF5 | `NOT_FOUND`, `VEHICLE_NOT_FOUND`, `VEHICLE_INACTIVE`, `VEHICLE_HAS_EXIT_READER`, `INVALID_DEVICE_KIND` |
| POST | `/api/v1/pos/exit-reader/challenge` | Công khai (khóa công khai máy `EXIT_READER`) | P1 | `VALIDATION_ERROR` |
| POST | `/api/v1/pos/exit-reader/auth` | Máy `EXIT_READER` `ACTIVE` (chữ ký ECDSA trên nonce từ `/exit-reader/challenge`); trả token, `device.certificate`, `hmac_key`, `event_chain` | P1 | `DEVICE_PROOF_INVALID`, `DEVICE_NOT_ACTIVE` |
| GET | `/api/v1/pos/exit-reader/schedule` | Token `exit_reader`; trả ngày, giờ server, khóa công khai server, các ca của xe (chiều, chuyến đang chạy, chuyến dự kiến, trạm hai chiều; `accept_until` là mốc còn nhận quẹt sau khi tắt `READER`) | P1, P2, P6 | `FORBIDDEN` |
| POST | `/api/v1/pos/exit-reader/tap` | Token `exit_reader` (không nhận `user_id` từ client; kiểm chữ ký QR hoặc tra `card_uid`) | P2–P5, Q1–Q4 | `FORBIDDEN` |
| POST | `/api/v1/pos/exit-reader/sync` | Token `exit_reader` (kiểm HMAC mọi sự kiện mới; mỗi sự kiện có `status` và `reject_code` riêng) | Q5 | `FORBIDDEN`; theo sự kiện: `HMAC_INVALID`, `MISSING_HMAC_CHAIN`, `SEQ_CONFLICT`, `EVENT_ID_CONFLICT`, `EVENT_PAYLOAD_INVALID`, `EVENT_CONFLICT`, `FARE_NOT_CONFIGURED` |
| POST | `/api/v1/pos/exit-reader/positions` | Token `exit_reader` | P2 | `FORBIDDEN` |

Quy tắc đầu đọc:
- `POST /api/v1/pos/auth/login` thêm trường tùy chọn `device_kind` (`POS` | `EXIT_READER`) và `vehicle_plate` cho IT chuẩn bị máy ([device-enrollment](../04-functions/device-enrollment.md) cách 1); thiếu xe trả `422 VEHICLE_REQUIRED` kèm `vehicles` (`[{plate, has_exit_reader}]`). Lỗi thêm: `VEHICLE_NOT_FOUND`, `VEHICLE_INACTIVE`, `VEHICLE_HAS_EXIT_READER`, `DEVICE_KIND_MISMATCH`, `IT_REQUIRED`.
- `tap` dùng giờ server, bỏ qua `scanned_at` và `device_seq` của client; chỉ `sync` dùng giờ máy. Công thức `hmac_hex` (gồm cả `scanned_at`, `lat`, `lng`) ở `packages/api-client/src/types/dot9.ts`. Thiếu số thứ tự chưa đánh dấu; liền số mà sai `prev_hmac_hex` hoặc sự kiện bị từ chối vì HMAC thì ghi `CHAIN_GAP`.
- Ghép lượt lên trong `EXIT_MATCH_HOURS`; lúc lên không bật cách nào (`exit_methods` rỗng) thì không hoàn. Mỗi lượt lên tối đa một lượt xuống từ đầu đọc.
- Trạm xuống: server suy từ `lat/lng` theo chiều của lượt lên (trạm gần nhất từ trạm lên trở đi, tối đa 500 m), không được thì dùng `stop_seq` máy gửi. `stop_seq` có thể rỗng (chuỗi HMAC để rỗng ô đó). Không xác định được, hoặc `stop_seq` trước trạm lên: ghi lượt nhưng không ghép, giữ giá bậc cao nhất, trả `GRAY` `reason = NO_STOP`, không tính là quẹt trùng. Lượt chưa có lượt lên mà có `lat/lng` thì suy trạm khi ghép.
- `tap` và `sync` **không bao giờ trả Đỏ** (`GREEN` hoặc `YELLOW` hoặc `GRAY`/không tìm thấy lượt lên hoặc tuyến không bật `READER` / đồng giá).
- Ghép lượt lên cùng `vehicle_plate` (bỏ điều kiện biển số nếu chuyến đó `incident = true`).
- Tính lại tiền hoàn dùng lại `FareWalletService.recalculate_week_scans_in_tx` và view `v_ride_fares`, không viết đường tính tiền thứ hai.
- Lượt xuống về trước lượt lên: lưu `scan_logs` `tap = OFF`, `matched_on_id = NULL`, `mode = PENDING`; khi lượt lên đồng bộ về (online hoặc offline POS) sẽ tự ghép trong cùng giao dịch và hoàn chênh đúng một lần. Quẹt lại cho cùng lượt lên (kể cả sau 10 phút) trả `YELLOW`, không hoàn thêm.
- Đã hoàn qua `APP_GPS` rồi đầu đọc cùng xe ghi nhận xuống ở trạm xa hơn: `matched_on_id` chuyển sang lượt đầu đọc (ưu tiên hơn app), tính lại qua `recalculate_week_scans_in_tx` và thu lại phần chênh thừa (`FARE_ADJUST_CHARGE`).

### App Nhân viên (`mobile/staff`, `BE12`, `FE12`)

Token `client = staff` chỉ dùng được dưới `/api/v1/staff/*`; gọi bất kỳ API soát vé, bán vé, mở ca, quầy, admin nào đều trả `403 FORBIDDEN`. Nhân viên chỉ xem được ca, chuyến, lương, đơn nghỉ và yêu cầu hỗ trợ của chính mình (kể cả khi đoán `id` của người khác → `404`).

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
| --- | --- | --- | --- | --- |
| POST | `/api/v1/staff/auth/login` | `CREW`, `CASHIER` | R1 | `INVALID_CREDENTIALS`, `CLIENT_ROLE_MISMATCH` |
| GET | `/api/v1/staff/me` | `CREW`, `CASHIER` | R4, R13–R15, TA2, TA4, TA6, TA8 | — |
| GET | `/api/v1/staff/shifts` | `CREW`, `CASHIER` | R2, R3, R6–R8, R10–R12 | — |
| GET | `/api/v1/staff/trips` | `CREW`, `CASHIER` | R4, S2 | `VALIDATION_ERROR` |
| GET | `/api/v1/staff/payroll` | `CREW`, `CASHIER` | S1–S6 | `VALIDATION_ERROR` |
| GET | `/api/v1/staff/absences` | `CREW`, `CASHIER` | T1, T3, T4, T6, T8, T9, T11 | — |
| GET | `/api/v1/staff/absences/{absence_id}/attachments/{attachment_id}` | `CREW`, `CASHIER` (đơn của mình) | Ảnh đơn nghỉ | `NOT_FOUND` |
| GET | `/api/v1/staff/absences/preview` | `CREW`, `CASHIER` | T2, T5, T7, T10, T12 | `VALIDATION_ERROR` |
| POST | `/api/v1/staff/absences` | `CREW`, `CASHIER` | T2, T5, T7, T10, T12 | `ABSENCE_OVERLAP`, `NOTICE_TOO_SHORT`, `SHIFT_ALREADY_OPEN`, `VALIDATION_ERROR` |
| POST | `/api/v1/staff/absences/{id}/withdraw` | `CREW`, `CASHIER` | T3, T8 | `NOT_FOUND`, `CANNOT_WITHDRAW_APPROVED`, `INVALID_STATUS` |
| GET | `/api/v1/staff/support-tickets` | `CREW`, `CASHIER` | TA1, TA3, TA7 | — |
| GET | `/api/v1/staff/support-tickets/{ticket_id}/attachments/{attachment_id}` | `CREW`, `CASHIER` (yêu cầu của mình) | Ảnh yêu cầu | `NOT_FOUND` |
| POST | `/api/v1/staff/support-tickets` | `CREW`, `CASHIER` | TA2, TA6, R15 | `VALIDATION_ERROR` |
| POST | `/api/v1/staff/support-tickets/{id}/notes` | `CREW`, `CASHIER` | TA3, TA7 | `NOT_FOUND`, `INVALID_STATUS`, `VALIDATION_ERROR` |
| POST | `/api/v1/staff/support-tickets/{id}/reopen` | `CREW`, `CASHIER` | TA3, TA7 | `NOT_FOUND`, `INVALID_STATUS`, `REOPEN_WINDOW_EXPIRED` |
| GET | `/api/v1/staff/notifications` | `CREW`, `CASHIER` | R5, R9 | — |

Quy tắc `BE12`:
- Chuyến được tính công cho nhân viên mà khung giờ phân công (`start_at..end_at`) **chứa `trips.started_at`**; đổi người giữa chuyến không bao giờ tính hai lần; người vắng hoặc đã duyệt nghỉ không được tính.
- Lương tạm tính áp đơn giá `pay_rates` hiệu lực đúng vào `work_date` của từng ca; luôn kèm ghi chú `"Tạm tính, số chính thức theo bảng lương của đơn vị"`.
- Đơn nghỉ: chặn trùng ngày với đơn `PENDING`/`APPROVED` (`409 ABSENCE_OVERLAP`); gửi dưới `LEAVE_NOTICE_HOURS` (mặc định 24h) chỉ nhận `kind = SICK` và đánh dấu `urgent = true`; tới giờ ca mà vẫn `PENDING` thì hết hạn (`EXPIRED`); đơn đã `APPROVED` không rút được trên app (`409 CANNOT_WITHDRAW_APPROVED`).
- Yêu cầu hỗ trợ: tự gắn `during_shift = true` nếu nhân viên đang có ca `OPEN`; chỉ mở lại được đơn `RESOLVED` của chính mình trong 24 giờ (`409 REOPEN_WINDOW_EXPIRED`).

Phản hồi App Nhân viên:
- `me`: `{user_id, username, full_name, phone_masked, company_id, company_name, roles, open_shift, last_device{id,name,kind,used_at}|null}`; `last_device` là máy của ca gần nhất người đó mở. Số điện thoại luôn che.
- `shifts?week_start=`: mỗi ca kèm `pos_holder`, `pos_holder_name`, `companions[{full_name,duty}]`, `planned_trips_count`, `counter_device_name`, `handover_from`, `handover_to`, `is_new`; gồm cả ca `CANCELLED`, `NEEDS_REPLACEMENT`.
- `trips?month=`: `items` là chuyến đã chạy (`planned_departure`, `punctuality` `ON_TIME` | `LATE` | `UNSCHEDULED` | null, `late_minutes`, `auto_closed`); `planned_not_run[{assignment_id,work_date,planned_departure,direction,status}]` với `status` `MISSED` | `PENDING_SYNC` | `UPCOMING`; `sync_pending_assignments`. Trễ là quá 5 phút; ghép theo [timetable-dispatch mục 6](../04-functions/timetable-dispatch.md).
- `payroll?month=`: mỗi ca kèm `route_ref`, `counter_location`, `start_at`, `end_at`, `opened_at`, `closed_at`, `planned_trips_count`, `sync_pending`. Ca chưa bắt đầu và chưa có chuyến thì không tính.
- Chờ đồng bộ: ca xe đã hết giờ mà ca POS của xe còn `OPEN`.
- `absences/preview?from_date=&to_date=&kind=`: chỉ đọc, trả `affected_shifts`, `urgent`, `notice_hours`, `hours_until_first_shift`, `blocked_code` (`SHIFT_ALREADY_OPEN` | `ABSENCE_OVERLAP` | `NOTICE_TOO_SHORT` | null), `blocked_message`. Gửi, rút, liệt kê đơn đều trả đủ đơn kèm `affected_shifts`.
- Yêu cầu hỗ trợ: `kind` `ACCOUNT` | `DEVICE` | `NETWORK` | `OTHER`; `device_id` tùy chọn, chỉ nhận máy người gửi đã mở ca. `notes` `{note}` và lý do mở lại được nối vào `description` (tối đa 4000 ký tự).

## Phản ánh dịch vụ

Quy tắc: [service-feedback](../04-functions/service-feedback.md).

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
|---|---|---|---|---|
| GET | `/api/v1/passenger/feedback` | `PASSENGER` | App: Phản ánh dịch vụ | — |
| POST | `/api/v1/passenger/feedback` | `PASSENGER` | App: Phản ánh dịch vụ | `VALIDATION_ERROR`, `NOT_FOUND`, `FEEDBACK_LIMIT` |
| GET | `/api/v1/admin/feedback` | `MANAGER:COMPANY`, `MANAGER:CENTER_CARE` | Web: Phản ánh khách | — |
| POST | `/api/v1/admin/feedback/{id}/reply` | `MANAGER:COMPANY` | Web: Phản ánh khách | `NOT_FOUND`, `INVALID_STATUS`, `SELF_ACTION_FORBIDDEN`, `VALIDATION_ERROR` |

## Nộp ngân hàng

Quy tắc: [shift-reconciliation](../04-functions/shift-reconciliation.md) mục "Nộp ngân hàng".

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
|---|---|---|---|---|
| GET | `/api/v1/admin/bank-deposits` | `MANAGER:COMPANY` | Web: Nộp ngân hàng | — |
| GET | `/api/v1/admin/bank-deposits/eligible-shifts` | `MANAGER:COMPANY` | Web: Nộp ngân hàng | — |
| POST | `/api/v1/admin/bank-deposits` | `MANAGER:COMPANY` | Web: Nộp ngân hàng | `NOT_FOUND`, `SHIFT_NOT_DEPOSITABLE`, `REASON_REQUIRED`, `VALIDATION_ERROR` |
| POST | `/api/v1/admin/bank-deposits/{id}/void` | `MANAGER:COMPANY` | Web: Nộp ngân hàng | `NOT_FOUND`, `SELF_APPROVAL_FORBIDDEN`, `ALREADY_VOIDED`, `REASON_REQUIRED` |
| GET | `/api/v1/admin/bank-deposits/{id}/proof` | `MANAGER:COMPANY` | Web: Nộp ngân hàng | `NOT_FOUND` |

## Trao đổi trong yêu cầu, tình trạng máy, nhật ký đơn vị

| Phương thức | Đường dẫn | Vai trò | Màn dùng | Mã lỗi |
|---|---|---|---|---|
| POST | `/api/v1/admin/support-tickets/{id}/messages` | `IT`; `MANAGER:COMPANY` khi tự gửi, gửi hộ, hoặc yêu cầu đang `WAITING_MANAGER` (trường `can_message` cho biết) | Web: Yêu cầu hỗ trợ | `NOT_FOUND`, `FORBIDDEN`, `INVALID_STATUS`, `VALIDATION_ERROR` |
| POST | `/api/v1/pos/device-status` | `CREW` | POS (tự gửi) | — |
| GET | `/api/v1/admin/unit-audit-logs` | `IT` | Web: Nhật ký đơn vị | `NOT_FOUND` |

Người gửi trên App Nhân viên trả lời bằng `POST /api/v1/staff/support-tickets/{id}/notes`; trao đổi nằm ở `messages` của yêu cầu.

Tham số thêm cho Web IT (2026-12-27):
- `POST support-tickets`: `IT` chỉ ghi hộ, bắt buộc `for_user_id` là `CREW`, `CASHIER` của đơn vị.
- `POST support-tickets/{id}/actions`: `name` là tên máy khi `APPROVE_DEVICE`.
- `GET unit-audit-logs`: lọc `group` (`account`, `device`, `session`), `from`, `to`; `USER_UPDATE` có thêm `roles_before`, `roles_after`.
- `GET devices`: `q` tìm theo tên, mã, người dùng.
- `POST users/{user_id}/phone-change`: đang có đề nghị chờ thì phải gửi `replace_pending: true` mới thay được.

## Bổ sung 2026-12-26

| Phương thức | Đường dẫn | Vai trò | Mã lỗi |
| --- | --- | --- | --- |
| GET | `/api/v1/admin/center/passengers/lookup?q=&reason=` | `MANAGER:CENTER_CARE` | `REASON_REQUIRED` |
| GET | `/api/v1/admin/center/passengers/{user_id}?reason=` | `MANAGER:CENTER_CARE` | `REASON_REQUIRED`, `SELF_ACTION_FORBIDDEN`, `NOT_FOUND` |
| POST | `/api/v1/admin/review-flags/{flag_id}/company-seen` | `MANAGER:COMPANY` | `NOT_FOUND` |
| POST | `/api/v1/admin/support-tickets/{id}/reopen` | `MANAGER:CENTER_CARE` | `NOT_FOUND`, `INVALID_STATUS`, `REOPEN_WINDOW_EXPIRED`, `VALIDATION_ERROR` |
| POST | `/api/v1/admin/company-documents` | `MANAGER:CENTER_OPS` | `VALIDATION_ERROR` |
| GET | `/api/v1/admin/company-documents/{doc_key}` | `MANAGER:CENTER_OPS`, `ADMIN` | `NOT_FOUND` |
| GET | `/api/v1/admin/companies/{id}/license-document` | `MANAGER:CENTER_OPS`, `ADMIN`, `MANAGER:COMPANY` | `NOT_FOUND` |
| POST | `/api/v1/admin/complaints/{id}/referrals` | `MANAGER:CENTER_CARE` | `NOT_FOUND`, `PERSONAL_DATA_NOT_ALLOWED`, `REFERRAL_EXISTS`, `VALIDATION_ERROR` |
| GET | `/api/v1/admin/ops-referrals` | `MANAGER:CENTER_OPS` | — |
| POST | `/api/v1/admin/ops-referrals/{id}/answer` | `MANAGER:CENTER_OPS` | `NOT_FOUND`, `INVALID_STATUS`, `VALIDATION_ERROR` |
| POST | `/api/v1/admin/blocked/users/{user_id}/unblock` `{reason}` | `MANAGER:CENTER_CARE` | `REASON_REQUIRED`, `USER_HAS_DEBT`, `NOT_FOUND` |
| POST | `/api/v1/admin/dispatch/{id}/swap-vehicle` `{vehicle_plate, reason?}` → `updated_assignments` (cả tổ cùng xe, chỉ ca chưa mở) | `MANAGER:COMPANY` | `ASSIGNMENT_NOT_CHANGEABLE`, `VEHICLE_BUSY`, `VEHICLE_BADGE_EXPIRED`, `NOT_FOUND`, `VALIDATION_ERROR` |
| GET | `/api/v1/app-version?app_name=passenger\|pos\|counter\|staff` (công khai, [docker.md](../09-deployment/docker.md)) | — | `VALIDATION_ERROR` |

`ChangeRequests` `kind = COMPANY`, `target_key = route_transfer:{route_id}`, `after = {to_company_id, handover_date, ends_on, contract_no?, award_type?, decision_no?}`: lỗi `ROUTE_HAS_FUTURE_CONTRACT`, `CONTRACT_NO_EXISTS`, `VALIDATION_ERROR`.

## Bổ sung thiết bị & lịch sử đăng nhập

| Phương thức | Đường dẫn | Vai trò | Mã lỗi |
| --- | --- | --- | --- |
| GET | `/api/v1/admin/devices/{device_id}` | `IT`, `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` | `NOT_FOUND` |
| GET | `/api/v1/admin/devices/{device_id}/history` | `IT`, `MANAGER:COMPANY`, `MANAGER:CENTER_OPS`, `MANAGER:CENTER_CARE` | `NOT_FOUND` |
| POST | `/api/v1/admin/devices/{device_id}/suspend` | `IT` | `NOT_FOUND`, `REASON_REQUIRED`, `DEVICE_NOT_ACTIVE` |
| POST | `/api/v1/admin/devices/{device_id}/unsuspend` | `IT` | `NOT_FOUND`, `REASON_REQUIRED`, `DEVICE_NOT_SUSPENDED`, `VEHICLE_HAS_EXIT_READER` |

- `POST .../suspend` và `POST .../unsuspend` nhận thân `{reason}` (bắt buộc).

- `GET /api/v1/admin/devices` nhận thêm bộ lọc `status=SUSPENDED`; mỗi thiết bị trả thêm trường tùy chọn `vehicle_plate`, `approved_at`, `approved_by_name`, `suspended_at`, `revoked_at`, `blacklist_version`, `server_blacklist_version`, `clock_offset_ms`, `clock_skew_warning` (`|clock_offset_ms| > 300000`).
- `POST /api/v1/pos/device-status` nhận thêm trường tùy chọn `blacklist_version` và `device_time_ms` (server tính `clock_offset_ms = server_ms - device_time_ms`; bỏ trống thì giữ giá trị cũ).
- `POST /api/v1/pos/devices/sync-token` và `POST /api/v1/pos/events/sync` chấp nhận cả máy `SUSPENDED` để đồng bộ nốt lượt offline ghi trước `suspended_at` (lượt sau mốc trả `reject_code = DEVICE_SUSPENDED`; response `sync-token` giữ `revoked_at` để tương thích app cũ và thêm tùy chọn `suspended_at`, `device_status`).
- `GET /api/v1/admin/users/{user_id}/login-history` trả thêm `ip_address`, `success`, `failure_reason` (gộp phiên thành công và `login_attempts` của tài khoản có thật).
- `PUT /api/v1/admin/devices/{device_id}/assign-vehicle` từ chối đầu đọc đã thu hồi (`409 DEVICE_ALREADY_REVOKED`) và chặn gắn vào xe đã có đầu đọc `ACTIVE` khác (`409 VEHICLE_HAS_EXIT_READER`).

## Mã lỗi bổ sung
Các mã có trong code nhưng chưa ghi ở những bảng trên (đối chiếu 2026-12-29).

| Mã lỗi | HTTP | Ý nghĩa |
|---|---|---|
| `ABSENCE_EXPIRED` | 409 | Đã tới giờ bắt đầu ca mà đơn nghỉ chưa được xử lý |
| `ALREADY_REVIEWED` | 400 | Hồ sơ đã được duyệt hoặc từ chối |
| `ASSIGNMENT_IN_PAST` | 422 | Sinh hoặc tạo ca cho thời gian đã qua |
| `NO_VEHICLES_AVAILABLE` | 422 | Đơn vị không có xe còn dùng và còn hạn phù hiệu để sinh ca |
| `CARD_LOCKED_BY_CUSTOMER` | 409 | Khách tự khóa thẻ nên không mở được từ lượt nghi vấn |
| `COMPLAINT_ALREADY_OPEN` | 409 | Lượt đi đã có khiếu nại đang mở |
| `COMPLAINT_TOO_OLD`, `COMPLAINT_WINDOW_EXPIRED` | 422 | Lượt đi quá 30 ngày (trên app, tại quầy) |
| `COMPANY_ALREADY_EXISTS` | 409 | Mã số doanh nghiệp hoặc số giấy phép đã có |
| `CONTRACT_ROUTE_OVERLAP` | 409 | Hai hợp đồng chồng ngày trên cùng tuyến |
| `LICENSE_DOCUMENT_REQUIRED`, `LICENSE_DOCUMENT_INVALID` | 422 | Thiếu, hoặc sai tệp bản chụp giấy phép |
| `MANAGER_NOT_FOUND` | 404 | Số điện thoại người quản lý hộ thẻ chưa có tài khoản |
| `PHONE_CHANGE_PENDING` | 403 | Quản lý đơn vị phải xác nhận đổi số trước |
| `REENABLE_REQUIRES_APPROVAL` | 422 | Bật lại cách xác nhận xuống đang tắt khẩn cấp phải qua Admin duyệt |
| `DEV_OTP_TOKEN_REQUIRED`, `DEV_OTP_TOKEN_INVALID`, `DEV_OTP_TOKEN_NOT_CONFIGURED` | 401, 403, 403 | Trang xem OTP của bản dev, demo thiếu, sai hoặc chưa đặt token |
