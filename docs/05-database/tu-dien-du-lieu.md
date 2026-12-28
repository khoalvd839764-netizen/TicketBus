# Từ điển dữ liệu

Sinh từ [ERD](../diagrams/erd/erd.md) bằng `python3 docs/src/build_tu_dien.py`; không sửa tay. Sai kiểu, khóa, ghi chú thì sửa ERD; sai ý nghĩa thì sửa trong script.

72 bảng, 686 cột. PK: khóa chính (nhiều cột PK là khóa ghép). FK: khóa ngoại. UK: không trùng. Cột "Trống": có được để trống không.

## Đơn vị, người, thiết bị (`identity`)

### `TransportCompanies`
Đơn vị vận tải.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `name` | text |  | không | Tên đơn vị |
| `business_code` | text | UK | không | mã số doanh nghiệp |
| `address` | text |  | không | Địa chỉ |
| `legal_representative` | text |  | không | Người đại diện pháp luật |
| `license_no` | text | UK | không | giấy phép kinh doanh vận tải |
| `license_issued_at` | date |  | không | Ngày cấp giấy phép |
| `license_issuer` | text |  | không | Nơi cấp giấy phép |
| `license_document_url` | text |  | không | Bản chụp giấy phép, chỉ tải qua API có kiểm quyền |
| `status` | text |  | không | Trạng thái. PENDING, ACTIVE, SUSPENDED, TERMINATED |
| `status_reason` | text |  | có | Lý do tạm ngừng hoặc chấm dứt |

### `Users`
Mọi người dùng: khách, nhân viên, quản lý.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `phone` | text | UK | không | bắt buộc |
| `username` | text | UK | có | chỉ nhân viên, quản lý |
| `password_hash` | text |  | có | rỗng với khách (đăng nhập OTP) |
| `pending_phone` | text |  | có | chờ Quản lý đơn vị xác nhận |
| `pending_phone_by` | uuid | FK → `Users` | có | Người nhập số mới |
| `pending_phone_requested_at` | timestamptz |  | có | lúc IT đề nghị đổi số |
| `full_name` | text |  | có | Họ tên; rỗng khi quầy chỉ tạo bằng số điện thoại |
| `company_id` | uuid | FK → `TransportCompanies` | có | Đơn vị vận tải. nhân viên của đơn vị; rỗng: khách, người của Trung tâm |
| `cccd_hash` | text | UK | có | có thể rỗng |
| `birth_year` | integer |  | có | Năm sinh, để tính ưu đãi |
| `concession` | text |  | không | NONE, ELDERLY, STUDENT |
| `concession_until` | date |  | có | HSSV: 30/9 |
| `concession_since` | timestamptz |  | có | ngày kích hoạt ưu đãi; rỗng: chưa ghi nhận |
| `ekyc_verified` | boolean |  | không | Đã xác thực danh tính (giả lập) |
| `ekyc_status` | text |  | không | Trạng thái hồ sơ định danh. NONE, AUTO_APPROVED, PENDING_REVIEW, APPROVED, REVOKED |
| `ekyc_revoked_reason` | text |  | có | Lý do thu hồi. giữ tới khi được duyệt lại |
| `ekyc_reviewed_by` | uuid | FK → `Users` | có | Người duyệt hoặc thu hồi |
| `ekyc_reviewed_at` | timestamptz |  | có | Lúc duyệt hoặc thu hồi |
| `ekyc_submitted_at` | timestamptz |  | có | Lúc khách nộp gần nhất |
| `birth_date` | date |  | có | Ngày sinh theo CCCD |
| `hometown` | text |  | có | Quê quán theo CCCD |
| `cccd_front_image_url` | text |  | có | Ảnh mặt trước CCCD. tên tệp, chỉ tải qua API |
| `cccd_back_image_url` | text |  | có | Ảnh mặt sau CCCD |
| `cccd_selfie_image_url` | text |  | có | Ảnh khuôn mặt |
| `status` | text |  | không | Trạng thái. PENDING (chờ kích hoạt nhân viên hoặc dữ liệu cũ chờ Admin thứ hai), ACTIVE, LOCKED, DELETED (ẩn danh) |
| `created_by` | uuid | FK → `Users` | có | Người tạo hoặc soạn |
| `approved_by` | uuid | FK → `Users` | có | khác created_by |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `UserRoles`
Vai trò của từng người.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `user_id` | uuid | PK, FK → `Users` | không | Người dùng |
| `role` | text | PK | không | PASSENGER, CREW, CASHIER, MANAGER, IT, ADMIN |
| `scope` | text |  | có | COMPANY, CENTER_OPS, CENTER_CARE, chỉ MANAGER; duy nhất theo (user_id, role, scope) |

### `Devices`
Điện thoại khách, POS, đầu đọc cửa ra, máy quầy, điện thoại nhân viên.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `kind` | text |  | không | Loại. PASSENGER_PHONE, POS, EXIT_READER, COUNTER, STAFF_PHONE |
| `name` | text |  | có | Tên. vd POS-014 |
| `status` | text |  | không | Trạng thái. PENDING, ACTIVE, SUSPENDED, REJECTED, REVOKED; máy khách và App Nhân viên: ACTIVE ngay |
| `approved_by` | uuid | FK → `Users` | có | IT đơn vị; Quản lý đơn vị khi khẩn cấp |
| `approved_at` | timestamptz |  | có | Lúc duyệt |
| `decision_note` | text |  | có | bắt buộc khi từ chối hoặc duyệt khẩn cấp |
| `enrolled_at` | timestamptz |  | không | Lúc máy gửi khóa công khai |
| `last_used_at` | timestamptz |  | có | Lần dùng gần nhất |
| `hmac_key_enc` | bytea |  | có | POS, EXIT_READER; mã hóa |
| `user_id` | uuid | FK → `Users` | có | Người dùng. PASSENGER_PHONE, STAFF_PHONE |
| `company_id` | uuid | FK → `TransportCompanies` | có | Đơn vị vận tải. rỗng với điện thoại cá nhân |
| `vehicle_plate` | text |  | có | Biển số xe, chụp lại lúc ghi. chỉ EXIT_READER (POS cầm tay không gắn xe) |
| `counter_location` | text |  | có | chỉ COUNTER |
| `public_key` | bytea |  | không | ECDSA P-256, máy tự sinh khi đăng nhập lần đầu |
| `cert_expires_at` | timestamptz |  | có | Hạn chứng chỉ; rỗng khi chưa duyệt |
| `revoked_at` | timestamptz |  | có | Lúc thu hồi; rỗng = còn dùng |
| `suspicious` | boolean |  | không | chuỗi băm đứt |
| `last_seq` | bigint |  | có | số thứ tự sự kiện cuối |
| `last_hmac` | bytea |  | có | HMAC của sự kiện cuối, để kiểm chuỗi |
| `revoke_version` | bigint |  | có | đồng bộ danh sách thu hồi xuống POS |
| `pairing_code` | text |  | có | mã 6 ký tự rút từ khóa công khai |
| `attached_to` | text |  | có | vị trí gắn máy (vd Kho chung, biển số) |
| `enrolled_by_user_id` | uuid | FK → `Users` | có | người đăng nhập lần đầu tạo yêu cầu |
| `enrollment_expires_at` | timestamptz |  | có | hạn 24 giờ của yêu cầu duyệt máy |
| `enrollment_claimed_at` | timestamptz |  | có | đánh dấu claim đã cấp token một lần |
| `approved_in_emergency` | boolean |  | không | true khi Quản lý đơn vị duyệt khẩn cấp |
| `status_reported_at` | timestamptz |  | có | Lúc máy báo tình trạng gần nhất. lúc POS báo tình trạng |
| `app_version` | text |  | có | Phiên bản app |
| `battery_pct` | integer |  | có | Phần trăm pin |
| `pending_count` | integer |  | có | Số lượt chưa đồng bộ. lượt chưa đồng bộ |
| `suspended_at` | timestamptz |  | có | Lúc tạm khóa. lúc IT tạm khóa; mở khóa thì rỗng |
| `blacklist_version` | bigint |  | có | Phiên bản danh sách chặn. bản danh sách chặn máy đang giữ |
| `clock_offset_ms` | bigint |  | có | Độ lệch đồng hồ, mili giây. giờ server trừ giờ máy |

### `DeviceChallenges`
Nonce chứng minh khóa thiết bị, dùng một lần.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | có | Người dùng. rỗng với challenge POS công khai |
| `client` | text |  | không | passenger, pos, counter, staff |
| `public_key_hash` | bytea |  | không | ràng buộc nonce với khóa công khai |
| `nonce` | text | UK | không | ngẫu nhiên, dùng một lần |
| `expires_at` | timestamptz |  | không | Lúc hết hạn |
| `used_at` | timestamptz |  | có | Lúc dùng; mỗi nonce một lần |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `Sessions`
Phiên đăng nhập.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính. mã phiên trong JWT |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `device_id` | uuid | FK → `Devices` | có | Máy. rỗng với trình duyệt |
| `client` | text |  | không | passenger, pos, counter, staff, admin |
| `device_label` | text |  | có | vd Chrome trên Windows |
| `refresh_hash` | bytea |  | có | Refresh token dạng băm |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `last_seen_at` | timestamptz |  | không | Lần dùng gần nhất |
| `expires_at` | timestamptz |  | không | Lúc hết hạn |
| `revoked_at` | timestamptz |  | có | Lúc thu hồi; rỗng = còn dùng |
| `revoked_by` | uuid | FK → `Users` | có | Người thu hồi |
| `ip_address` | inet |  | có | Địa chỉ IP lúc đăng nhập. lấy sau nginx |

### `TrustedBrowsers`
Trình duyệt đã nhớ của Web Admin để bỏ qua OTP trong 30 ngày; chỉ thêm và thu hồi.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `token_hash` | bytea | UK | không | Token nhớ trình duyệt dạng băm. HMAC-SHA256 của token 256 bit trong cookie |
| `device_label` | text |  | có | Tên trình duyệt hoặc hệ điều hành. vd Chrome trên Windows |
| `ip_address` | inet |  | có | Địa chỉ IP gần nhất. lấy sau nginx |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `last_used_at` | timestamptz |  | không | Lần đăng nhập gần nhất bằng ghi nhớ |
| `expires_at` | timestamptz |  | không | Lúc hết hạn. hạn 30 ngày, không tự gia hạn |
| `revoked_at` | timestamptz |  | có | Lúc thu hồi; rỗng = còn dùng |
| `revoked_reason` | text |  | có | Lý do thu hồi ghi nhớ |

### `LoginAttempts`
Lần đăng nhập sai của tài khoản có thật; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng. chỉ khi khớp tài khoản có thật |
| `client` | text |  | không | App đăng nhập. pos, counter, staff, admin |
| `reason` | text |  | không | Lý do không vào được. mã lỗi, không lưu mật khẩu |
| `ip_address` | inet |  | có | Địa chỉ IP |
| `device_label` | text |  | có | Tên máy hoặc trình duyệt |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `RecordAttachments`
Ảnh đính kèm yêu cầu hỗ trợ, khiếu nại, đơn xin nghỉ; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `entity_type` | text |  | không | Loại bản ghi. SUPPORT_TICKET, SUPPORT_TICKET_MESSAGE, COMPLAINT, STAFF_ABSENCE |
| `entity_id` | uuid |  | không | Bản ghi chứa ảnh. mã bản ghi theo entity_type, không có khóa ngoại |
| `storage_key` | text |  | không | Khóa tệp. tệp trên đĩa, chỉ tải qua API có kiểm quyền |
| `content_type` | text |  | không | Định dạng ảnh. image/jpeg, image/png, image/webp |
| `byte_size` | integer |  | không | Dung lượng, byte |
| `uploaded_by` | uuid | FK → `Users` | không | Người gửi ảnh |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `OtpChallenges`
Mã OTP đã gửi.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | có | Người dùng. rỗng khi đăng ký mới |
| `phone` | text |  | không | Số nhận mã |
| `purpose` | text |  | không | LOGIN, RESET_PASSWORD, CHANGE_DEVICE, REPORT_LOST, CARD_ISSUE, REPLACE_CARD, LOOKUP |
| `code_hash` | bytea |  | không | Mã OTP dạng băm |
| `attempts` | integer |  | không | Số lần nhập sai |
| `expires_at` | timestamptz |  | không | Lúc hết hạn |
| `used_at` | timestamptz |  | có | Lúc dùng; mỗi mã một lần |
| `consumed_ops` | jsonb |  | không | thao tác quầy đã dùng mã; mỗi thao tác một lần |

### `Notifications`
Thông báo trong app.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `kind` | text |  | không | Loại thông báo |
| `title` | text |  | không | Tiêu đề |
| `body` | text |  | không | Nội dung |
| `data` | jsonb |  | có | màn cần mở |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `read_at` | timestamptz |  | có | Lúc đọc |

### `SupportTickets`
Yêu cầu hỗ trợ kỹ thuật.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng. người gửi |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `device_id` | uuid | FK → `Devices` | có | Máy. có thể rỗng |
| `review_flag_id` | uuid | FK → `ReviewFlags` | có | Lượt nghi vấn máy dẫn tới yêu cầu kiểm tra. lượt nghi vấn dẫn tới yêu cầu kiểm tra máy, có thể rỗng |
| `kind` | text |  | không | Loại. ACCOUNT, DEVICE, NETWORK, OTHER |
| `description` | text |  | không | Mô tả của người gửi |
| `during_shift` | boolean |  | không | server đánh dấu |
| `status` | text |  | không | Trạng thái. OPEN, IN_PROGRESS, WAITING_MANAGER, RESOLVED |
| `handled_by` | uuid | FK → `Users` | có | Người xử lý |
| `resolution` | text |  | có | Cách xử lý |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `resolved_at` | timestamptz |  | có | Lúc xử lý xong |

## Tuyến, trạm, độ đông (`route_crowding`)

### `Routes`
Tuyến xe buýt.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `network` | text |  | không | khóa cùng ref |
| `ref` | text |  | không | Số hiệu tuyến |
| `name` | text |  | không | Tên |
| `company_id` | uuid | FK → `TransportCompanies` | có | Đơn vị vận tải. đơn vị đang khai thác, theo ContractRoutes còn hạn |
| `exit_methods_suspended` | text |  | có | APP, READER đang bị tắt khẩn cấp; có hiệu lực ngay, bật lại phải qua duyệt |

### `RouteVersions`
Nhóm giá, cách tính, cách xác nhận xuống của tuyến theo từng thời kỳ.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `route_id` | uuid | FK → `Routes` | không | Tuyến |
| `fare_group_id` | uuid | FK → `FareGroups` | không | Nhóm giá |
| `fare_mode` | text |  | không | FLAT, STOP_COUNT |
| `exit_methods` | text |  | có | tập con của APP, READER; NONE = tắt hết; rỗng = theo mặc định |
| `name` | text |  | không | Tên. tên tuyến mới từ valid_from; rỗng = không đổi tên |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `Stops`
Trạm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `osm_id` | text |  | có | Mã trên OpenStreetMap |
| `name` | text |  | không | Tên |
| `lat` | double precision |  | không | Vĩ độ |
| `lng` | double precision |  | không | Kinh độ |

### `RouteStops`
Thứ tự trạm trên từng chiều của tuyến.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `route_id` | uuid | PK, FK → `Routes` | không | Tuyến |
| `stop_id` | uuid | FK → `Stops` | không | Trạm |
| `direction` | text | PK | không | OUT, BACK |
| `seq` | integer | PK | không | dùng để đếm số trạm |
| `valid_from` | date | PK | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `CompanyContracts`
Hợp đồng giữa Trung tâm và đơn vị vận tải.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `contract_no` | text | UK | không | Số hợp đồng |
| `award_type` | text |  | không | TENDER, ORDER |
| `decision_no` | text |  | có | quyết định trúng thầu hoặc đặt hàng |
| `starts_on` | date |  | không | Ngày bắt đầu |
| `ends_on` | date |  | không | Ngày kết thúc |
| `document_url` | text |  | không | Đường dẫn tệp, chỉ tải qua API có kiểm quyền |

### `ContractRoutes`
Tuyến được giao theo hợp đồng.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `contract_id` | uuid | PK, FK → `CompanyContracts` | không | Hợp đồng |
| `route_id` | uuid | PK, FK → `Routes` | không | Tuyến |
| `valid_from` | date | PK | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn. không chồng ngày với hợp đồng khác trên cùng tuyến |

### `TripOccupancy`
Số lượt lên, xuống của chuyến, để ước tính độ đông.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `trip_id` | uuid | PK, FK → `Trips` | không | Chuyến |
| `route_id` | uuid | FK → `Routes` | không | Tuyến |
| `direction` | text |  | không | OUT, BACK |
| `boarded` | integer |  | không | số lượt lên |
| `exited` | integer |  | không | số lượt xác nhận xuống |
| `updated_at` | timestamptz |  | không | Lần cập nhật gần nhất |

### `TripRatings`
Khách đánh giá sau chuyến.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `scan_log_id` | uuid | PK, FK → `ScanLogs` | không | Lượt đi |
| `crowd` | text |  | không | LOW, MEDIUM, HIGH |
| `stars` | integer |  | có | 1-5, có thể rỗng |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `Places`
Địa điểm để khách tìm, từ Overture Maps.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `source` | text |  | không | Nguồn dữ liệu. OVERTURE |
| `source_ref` | text | UK | không | mã địa điểm ở nguồn |
| `name` | text |  | không | Tên |
| `name_search` | text |  | không | tên không dấu, chữ thường, để tìm |
| `address` | text |  | có | Địa chỉ |
| `address_search` | text |  | có | địa chỉ không dấu, chữ thường, để tìm |
| `category` | text |  | có | Loại địa điểm theo nguồn |
| `lat` | double precision |  | không | Vĩ độ |
| `lng` | double precision |  | không | Kinh độ |
| `confidence` | double precision |  | không | độ tin cậy của nguồn, 0-1 |
| `data_release` | text |  | không | bản phát hành đã nạp |

### `RouteShapes`
Đường chạy của tuyến theo từng chiều, để vẽ và tính quãng đường.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `route_id` | uuid | PK, FK → `Routes` | không | Tuyến |
| `direction` | text | PK | không | OUT, BACK |
| `valid_from` | date | PK | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |
| `path` | jsonb |  | không | mảng [lat, lng] theo chiều chạy |

## Ví, giá, vé, thẻ (`fare_wallet`)

### `Wallets`
Ví, mỗi người một ví.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users`, UK | không | Người dùng |
| `debt_balance` | integer |  | không | cache, tính từ sổ cái |

### `WalletTransactions`
Sổ cái, chỉ thêm; số dư là tổng các dòng.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `wallet_id` | uuid | FK → `Wallets` | không | Ví |
| `type` | text |  | không | TOPUP, CASH_TOPUP, FARE, FARE_ADJUST_REFUND, FARE_ADJUST_CHARGE (thu lại, tính lại), DEBT, DEBT_REPAY, COMPLAINT_REFUND, CARD_DEPOSIT, DEPOSIT_REFUND, CARD_RETURN_REFUND, PASS_PURCHASE, PASS_REFUND |
| `amount` | integer |  | không | âm = trừ |
| `scan_log_id` | uuid | FK → `ScanLogs` | có | Lượt đi |
| `shift_id` | uuid | FK → `Shifts` | có | Ca. giao dịch tiền mặt |
| `complaint_id` | uuid | FK → `Complaints` | có | Khiếu nại |
| `payment_order_id` | uuid | FK → `PaymentOrders` | có | TOPUP |
| `pass_id` | uuid | FK → `Passes` | có | Vé kỳ. PASS_PURCHASE, PASS_REFUND |
| `idempotency_key` | text | UK | không | Mã chống ghi trùng khi gửi lại |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `PaymentOrders`
Lệnh nạp qua cổng thanh toán giả lập.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `code` | text | UK | không | mã giao dịch hiện cho khách |
| `wallet_id` | uuid | FK → `Wallets` | không | Ví |
| `gateway` | text |  | không | MOMO, VNPAY, VIETQR |
| `amount` | integer |  | không | Số tiền nạp, đồng |
| `status` | text |  | không | Trạng thái. PENDING, SUCCEEDED, FAILED |
| `idempotency_key` | text |  | có | Mã chống ghi trùng khi gửi lại. không trùng trong một ví |
| `gateway_tx_id` | text | UK | có | Mã đối chiếu với cổng. mã giao dịch của cổng |
| `failure_reason` | text |  | có | Lý do thất bại |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `settled_at` | timestamptz |  | có | Lúc cổng trả kết quả |

### `PayeeAccounts`
Tài khoản nhận tiền nạp ví, chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `seq` | bigint | PK | không | dòng mới nhất là tài khoản đang dùng |
| `bank_bin` | text |  | không | mã ngân hàng NAPAS |
| `account_number` | text |  | không | Số tài khoản |
| `account_name` | text |  | không | Tên chủ tài khoản |
| `change_request_id` | uuid | FK → `ChangeRequests` | không | yêu cầu đã được duyệt |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `PhysicalCards`
Thẻ NFC, chỉ là mã định danh.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `uid` | text | UK | không | mã thẻ, là mã định danh |
| `owner_user_id` | uuid | FK → `Users` | không | bắt buộc |
| `managed_by_user_id` | uuid | FK → `Users` | có | Người thân quản lý hộ |
| `card_type` | text |  | không | STANDARD, CONCESSION |
| `expiry_date` | date |  | có | Hạn thẻ |
| `deposit_amount` | integer |  | không | Tiền cọc đã thu, đồng |
| `status` | text |  | không | Trạng thái. ACTIVE, LOCKED, RETURNED |
| `locked_at` | timestamptz |  | có | Lúc khóa; lượt sau lúc này không tính cho khách |
| `issued_at` | timestamptz |  | không | ngày phát, trống nếu không rõ |

### `Passes`
Vé ngày, tuần, tháng.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `kind` | text |  | không | Loại. DAY, WEEK, MONTH_ROUTE, MONTH_ALL |
| `price` | integer |  | không | Giá lúc mua, đồng |
| `purchased_at` | timestamptz |  | không | Lúc mua |
| `activated_at` | timestamptz |  | có | Lúc lượt đầu tiên; rỗng = chưa dùng |
| `activate_before` | timestamptz |  | không | mua + số ngày cấu hình, mặc định 30 |
| `valid_until` | timestamptz |  | có | Hạn dùng, tính từ lúc kích hoạt |
| `fare_group_id` | uuid | FK → `FareGroups` | có | Nhóm giá. chụp lại lúc mua; rỗng = không giới hạn theo nhóm giá |
| `cancelled_at` | timestamptz |  | có | Lúc khách hủy, đã hoàn 100% vào ví. chỉ hủy được khi chưa kích hoạt |

### `PassRoutes`
Tuyến mà vé kỳ được đi.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `pass_id` | uuid | PK, FK → `Passes` | không | Vé kỳ |
| `route_id` | uuid | PK, FK → `Routes` | không | Tuyến |

### `ChildPasses`
Mã QR in cho trẻ em.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `guardian_user_id` | uuid | FK → `Users` | không | Phụ huynh, chủ ví bị trừ |
| `display_name` | text |  | không | Tên gọi của con; không in lên QR |
| `birth_date` | date |  | không | Ngày sinh, để tính hạn |
| `qr_version` | integer |  | không | tăng khi đổi mã |
| `status` | text |  | không | Trạng thái. ACTIVE, LOCKED, EXPIRED |
| `valid_until` | date |  | không | sinh nhật 16 tuổi |

### `CardApplications`
Hồ sơ ưu đãi học sinh, sinh viên.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `kind` | text |  | không | Loại. STUDENT |
| `school` | text |  | không | Tên trường |
| `school_year` | text |  | không | Năm học |
| `document_url` | text |  | không | Đường dẫn tệp, chỉ tải qua API có kiểm quyền |
| `cccd_document_url` | text |  | có | Ảnh CCCD kèm hồ sơ. ảnh CCCD kèm hồ sơ |
| `received_by` | uuid | FK → `Users` | có | quầy, có thể rỗng |
| `reviewed_by` | uuid | FK → `Users` | có | Người duyệt. khác người tiếp nhận |
| `status` | text |  | không | Trạng thái. SUBMITTED, APPROVED, REJECTED |
| `reject_reason` | text |  | có | Lý do từ chối |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `reviewed_at` | timestamptz |  | có | Lúc duyệt hoặc từ chối |

### `FareGroups`
Nhóm giá.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `name` | text | UK | không | Tên. Nội thành, Ngoại thành... |

### `FareGroupPrices`
Giá gốc của nhóm theo từng thời kỳ.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `fare_group_id` | uuid | FK → `FareGroups` | không | Nhóm giá |
| `base_fare` | integer |  | không | Giá gốc vé lượt, đồng |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `PassPrices`
Giá bán vé ngày, tuần, tháng theo từng thời kỳ.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `kind` | text |  | không | Loại. DAY, WEEK, MONTH_ROUTE, MONTH_ALL |
| `fare_group_id` | uuid | FK → `FareGroups` | có | Nhóm giá. MONTH_ROUTE: nhóm giá của tuyến; loại khác: rỗng = mọi tuyến, có = chỉ tuyến của nhóm |
| `price` | integer |  | không | Giá bán, đồng |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `FareStopBands`
Bậc giá theo số trạm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `fare_group_id` | uuid | FK → `FareGroups` | không | Nhóm giá |
| `from_stops` | integer |  | không | Từ số trạm |
| `to_stops` | integer |  | có | rỗng = trở lên |
| `fare` | integer |  | không | Giá của bậc, đồng |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `TimeBands`
Khung giờ thấp điểm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `start_time` | time |  | không | Giờ bắt đầu |
| `end_time` | time |  | không | Giờ kết thúc |
| `discount_percent` | integer |  | không | thấp điểm -20% |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `FarePolicies`
Tham số chính sách giá.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `key` | text |  | không | TRANSFER_MINUTES, CAP_DAY_ENABLED, CAP_WEEK_ENABLED, CAP_DAY_RIDES, CAP_WEEK_RIDES, PASS_ACTIVATE_DAYS, STUDENT_PERCENT, CARD_DEPOSIT, CARD_CASH_REFUND_LIMIT, MIN_TOPUP, REFUND_APPROVAL_LIMIT, CHILD_FARE, ELDERLY_FARE, INFANT_MAX_AGE, CHILD_MAX_AGE, ELDERLY_MIN_AGE, CHILD_QR_ENABLED, CHILD_DAILY_LIMIT, CHILD_NO_BALANCE_ACTION, EXIT_METHODS, EXIT_WAIT_SECONDS, EXIT_RADIUS_M, EXIT_MAX_ACCURACY_M, EXIT_SECOND_MEASURE_S, EXIT_COUNTDOWN_S, EXIT_LEAVE_DISTANCE_M, EXIT_POLL_INTERVAL_S, EXIT_BUS_VISIT_WINDOW_MIN, EXIT_BUS_STALE_SECONDS, VEHICLE_POS_RETENTION_DAYS, POS_GPS_INTERVAL_S, EXIT_MATCH_HOURS, EXIT_SIGNAL_TTL_S, JOURNEY_WALK_MAX_M, JOURNEY_TRANSFER_WALK_M, JOURNEY_WALK_KMH, JOURNEY_BUS_KMH, JOURNEY_WAIT_MIN, JOURNEY_TRANSFER_PENALTY_MIN, PICKUP_TTL_MIN, PICKUP_SHOW_STOPS, PICKUP_RADIUS_M, PICKUP_MAX_PER_HOUR, STOP_MISMATCH_THRESHOLD, OFFLINE_EXIT_MAX_HOURS, STUDENT_EXPIRE_REMIND_DAYS, CHILD_EXPIRE_REMIND_DAYS, COMPANION_MAX_CHILDREN, MANUAL_HIGH_MIN_SCANS, MANUAL_HIGH_PERCENT |
| `value` | text |  | không | Giá trị, đọc theo `key` |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `Blacklist`
Thẻ, tài khoản, máy, mã trẻ em bị chặn.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `target_type` | text |  | không | CARD, USER, DEVICE, CHILD_PASS |
| `target_id` | uuid |  | không | Mã đối tượng, theo `target_type`; không có khóa ngoại |
| `child_qr_version` | integer |  | có | chỉ CHILD_PASS: chặn từ phiên bản này trở về trước |
| `reason` | text |  | không | Lý do. LOST, DEBT, SUSPECTED_CLONE, RETURNED, REPLACED, LOCKED_BY_OWNER |
| `version` | bigint |  | không | đồng bộ xuống POS |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `removed_at` | timestamptz |  | có | Lúc gỡ; rỗng = đang chặn |

## Xe, lịch, phân ca (`scheduling`)

### `Vehicles`
Xe của đơn vị.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `plate` | text | UK | không | biển số |
| `seats` | integer |  | không | Số chỗ |
| `badge_no` | text |  | không | phù hiệu XE BUÝT |
| `badge_expires_on` | date |  | không | Ngày hết hạn phù hiệu |
| `status` | text |  | không | Trạng thái. ACTIVE, INACTIVE |

### `Timetables`
Lịch chạy theo tuyến, chiều, loại ngày.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `route_id` | uuid | FK → `Routes` | không | Tuyến |
| `direction` | text |  | không | OUT, BACK |
| `day_type` | text |  | không | WEEKDAY, SATURDAY, SUNDAY_HOLIDAY |
| `mode` | text |  | không | HEADWAY, LIST |
| `headway_rules` | jsonb |  | có | giờ đầu, giờ cuối, phút/chuyến theo khung |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |

### `PlannedTrips`
Chuyến dự kiến.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `timetable_id` | uuid | FK → `Timetables` | không | Lịch chạy |
| `departure_time` | time |  | không | Giờ xuất bến |
| `arrival_time` | time |  | có | ước tính |

### `ShiftAssignments`
Ca được phân.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `route_id` | uuid | FK → `Routes` | có | Tuyến |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải. chụp lại, để nhân viên chuyển đơn vị không lộ ca cũ |
| `vehicle_plate` | text |  | có | Biển số xe, chụp lại lúc ghi. ca POS |
| `work_date` | date |  | không | Ngày làm |
| `role` | text |  | không | CREW, CASHIER |
| `duty` | text |  | có | DRIVER, ATTENDANT, chỉ CREW |
| `pos_holder` | boolean |  | không | đúng một người mỗi xe, mỗi khung giờ |
| `start_at` | timestamptz |  | không | Giờ bắt đầu dự kiến |
| `end_at` | timestamptz |  | không | Giờ kết thúc dự kiến |
| `counter_location` | text |  | có | ca quầy |
| `status` | text |  | không | Trạng thái. DRAFT, PUBLISHED, OPEN, DONE, NEEDS_REPLACEMENT, CANCELLED |
| `override_reason` | text |  | có | vi phạm ràng buộc mềm |

### `ShiftAssignmentTrips`
Chuyến dự kiến của ca.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `shift_assignment_id` | uuid | PK, FK → `ShiftAssignments` | không | Ca được phân |
| `planned_trip_id` | uuid | PK, FK → `PlannedTrips` | không | Chuyến dự kiến |

### `StaffAbsences`
Đơn xin nghỉ.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải. chụp lại |
| `from_date` | date |  | không | Nghỉ từ ngày |
| `to_date` | date |  | không | Nghỉ tới ngày |
| `kind` | text |  | không | Loại. ANNUAL, SICK, PERSONAL |
| `reason` | text |  | có | Lý do |
| `urgent` | boolean |  | không | gửi dưới 24 giờ |
| `status` | text |  | không | Trạng thái. PENDING, APPROVED, REJECTED, CANCELLED, EXPIRED |
| `reviewed_by` | uuid | FK → `Users` | có | Người duyệt |
| `reject_reason` | text |  | có | Lý do từ chối |
| `created_at` | timestamptz |  | không | Lúc tạo. tính mốc 24 giờ |
| `reviewed_at` | timestamptz |  | có | Lúc duyệt hoặc từ chối |

### `PayRates`
Đơn giá lương.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `duty` | text |  | không | DRIVER, ATTENDANT, CASHIER |
| `unit` | text |  | không | TRIP, HOUR |
| `rate` | integer |  | không | Đơn giá, đồng |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |
| `created_at` | timestamptz |  | không | Lúc tạo. cùng ngày hiệu lực thì bản tạo sau thắng |

### `PayBonusRules`
Mốc thưởng theo chuyến hoặc ngày công.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `duty` | text |  | không | DRIVER, ATTENDANT, CASHIER |
| `metric` | text |  | không | TRIPS, DAYS |
| `threshold` | integer |  | không | mốc chuyến hoặc ngày công |
| `amount` | integer |  | không | đồng mỗi chuyến (TRIPS) hoặc cộng một lần (DAYS) |
| `valid_from` | date |  | không | Ngày bắt đầu hiệu lực. ngày đầu tháng |
| `valid_to` | date |  | có | Ngày hết hiệu lực; rỗng = chưa có hạn |
| `created_by` | uuid | FK → `Users` | không | Người tạo hoặc soạn |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `PayAdjustments`
Khoản cộng hoặc điều chỉnh riêng theo tháng.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `month` | date |  | không | ngày đầu tháng |
| `kind` | text |  | không | Loại. ALLOWANCE, BONUS, BACKPAY, CORRECTION |
| `amount` | integer |  | không | dương; riêng CORRECTION âm |
| `reason` | text |  | không | Lý do |
| `corrects_id` | uuid | FK → `PayAdjustments` | có | khoản đã duyệt bị trừ lại |
| `status` | text |  | không | Trạng thái. PENDING, APPROVED, REJECTED, WITHDRAWN, VOIDED |
| `created_by` | uuid | FK → `Users` | không | Người tạo hoặc soạn |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `reviewed_by` | uuid | FK → `Users` | có | Người duyệt |
| `reviewed_at` | timestamptz |  | có | Lúc duyệt hoặc từ chối |
| `review_note` | text |  | có | Ghi chú khi duyệt hoặc từ chối |
| `voided_by` | uuid | FK → `Users` | có | Quản lý hủy khoản đã duyệt |
| `voided_at` | timestamptz |  | có | Lúc hủy |
| `void_reason` | text |  | có | Lý do hủy |

### `OpsSettings`
Ngưỡng vận hành.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `key` | text | PK | không | MAX_WORK_HOURS_DAY, MIN_REST_HOURS, LEAVE_NOTICE_HOURS, TRIP_MATCH_MINUTES |
| `value` | text |  | không | Giá trị, đọc theo `key` |

## Ca, lượt đi, khiếu nại (`pos_ops`)

### `Shifts`
Ca thực tế trên POS hoặc quầy.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `device_id` | uuid | FK → `Devices` | không | Máy |
| `route_id` | uuid | FK → `Routes` | có | Tuyến. ca POS |
| `vehicle_plate` | text |  | có | Biển số xe, chụp lại lúc ghi. ca POS, từ phân công |
| `role` | text |  | không | CREW, CASHIER |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải. chụp lại lúc mở ca |
| `opened_at` | timestamptz |  | không | Lúc mở ca |
| `closed_at` | timestamptz |  | có | Lúc kết ca |
| `clock_offset_ms` | integer |  | không | Độ lệch giờ máy so với server lúc mở ca, mili giây |
| `opening_cash` | integer |  | có | ca quầy |
| `cash_collected` | integer |  | có | hệ thống tính |
| `cash_received` | integer |  | có | người nhận bàn giao nhập |
| `received_by` | uuid | FK → `Users` | có | khác user_id |
| `received_at` | timestamptz |  | không | lúc nhận tiền bàn giao |
| `received_note` | text |  | không | ghi chú lúc nhận tiền |
| `shift_assignment_id` | uuid | FK → `ShiftAssignments` | không | Ca được phân |
| `received_in_shift_id` | uuid | FK → `Shifts` | có | ca quầy nhận tiền, có thể rỗng |
| `resolved_by` | uuid | FK → `Users` | có | xử lý lệch, khác received_by |
| `resolved_at` | timestamptz |  | không | Lúc xử lý xong. lúc xử lý lệch |
| `reprint_count` | integer |  | không | số vé in lại |
| `resolution` | text |  | có | Cách xử lý. PAID_BACK, MISCOUNT, COMPANY_BEARS |
| `discrepancy_reason` | text |  | có | Lý do lệch tiền |
| `force_closed_by` | uuid | FK → `Users` | có | Quản lý đơn vị đóng ca cưỡng bức; rỗng = kết ca bình thường |
| `force_close_reason` | text |  | có | Lý do đóng cưỡng bức, bắt buộc khi có người đóng |
| `slip_code` | text | UK | có | Mã phiếu. mã trên phiếu kết ca |
| `force_close_reason_code` | text |  | có | Nhóm lý do đóng cưỡng bức. DEVICE_BROKEN, DEVICE_LOST, OTHER |
| `status` | text |  | không | Trạng thái. OPEN, CLOSED, RECONCILED, DISCREPANCY |

### `Trips`
Chuyến đã chạy.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `shift_id` | uuid | FK → `Shifts` | không | Ca |
| `planned_trip_id` | uuid | FK → `PlannedTrips` | có | Chuyến dự kiến. có thể rỗng: ngoài lịch |
| `direction` | text |  | không | OUT, BACK |
| `started_at` | timestamptz |  | không | Lúc bắt đầu |
| `ended_at` | timestamptz |  | có | Lúc kết thúc |
| `auto_closed` | boolean |  | không | quên bấm, tự đóng sau 3 giờ |
| `incident` | boolean |  | không | xe hỏng giữa chuyến, khách chuyển sang xe khác |

### `VehiclePositions`
Vị trí xe, giữ 35 ngày.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `trip_id` | uuid | FK → `Trips` | có | Chuyến. rỗng nếu đầu đọc gửi mà chưa biết chuyến |
| `device_id` | uuid | FK → `Devices` | không | Máy. đầu đọc cửa ra hoặc POS |
| `vehicle_plate` | text |  | không | Biển số xe, chụp lại lúc ghi |
| `lat` | double precision |  | không | Vĩ độ |
| `lng` | double precision |  | không | Kinh độ |
| `accuracy_m` | double precision |  | có | Sai số GPS, mét |
| `recorded_at` | timestamptz |  | không | đã chỉnh lệch giờ; xóa sau 35 ngày |

### `ExitSignals`
Khách bấm xuống xe, để POS kêu báo; không dùng tính tiền.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính. UUIDv7 từ app hành khách |
| `scan_on_id` | uuid | FK → `ScanLogs`, UK | không | lượt lên; mỗi lượt một tín hiệu |
| `trip_id` | uuid | FK → `Trips` | không | Chuyến |
| `stop_seq` | integer |  | có | trạm gần khách lúc bấm; rỗng nếu không rõ |
| `created_at` | timestamptz |  | không | Lúc tạo. xóa sau 35 ngày |
| `delivered_at` | timestamptz |  | có | lúc POS nhận lần đầu; rỗng = chưa nhận |

### `PickupRequests`
Khách ở trạm báo xe đón; không lưu tọa độ.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính. UUIDv7 từ app hành khách |
| `user_id` | uuid | FK → `Users` | không | Người dùng. mỗi người tối đa một yêu cầu chưa đóng |
| `created_at` | timestamptz |  | không | Lúc tạo. xóa sau 35 ngày |
| `expires_at` | timestamptz |  | không | Lúc hết hạn |
| `closed_at` | timestamptz |  | có | Lúc đóng. rỗng = chưa đóng |
| `close_reason` | text |  | có | BOARDED, CANCELLED, LEFT_STOP, REPLACED, EXPIRED |

### `PickupRequestLines`
Tuyến được báo của một yêu cầu.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `request_id` | uuid | PK, FK → `PickupRequests` | không | Yêu cầu báo xe |
| `route_id` | uuid | PK, FK → `Routes` | không | Tuyến |
| `direction` | text | PK | không | OUT, BACK |
| `line_no` | integer |  | không | 0 = tuyến khách đã chọn |
| `stop_seq` | integer |  | không | trạm lên của tuyến này |
| `stop_name` | text |  | không | Tên trạm lên lúc báo |

### `PickupRequestBuses`
Xe chưa qua trạm và còn cách mấy trạm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `request_id` | uuid | PK, FK → `PickupRequests` | không | Yêu cầu báo xe |
| `trip_id` | uuid | PK, FK → `Trips` | không | Chuyến |
| `stops_away` | integer |  | không | xe còn cách mấy trạm |
| `seen_at` | timestamptz |  | không | lần POS hỏi gần nhất |

### `ScanLogs`
Từng lượt lên, xuống xe; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính. UUIDv7 từ POS, hoặc từ app với APP_GPS |
| `device_id` | uuid | FK → `Devices` | không | Máy. máy ghi lượt; APP_GPS: điện thoại khách |
| `device_seq` | bigint |  | có | rỗng với APP_GPS |
| `prev_hmac` | bytea |  | có | HMAC của sự kiện trước; rỗng với APP_GPS |
| `event_hmac` | bytea |  | có | Để đối chiếu chuỗi băm. HMAC của sự kiện sinh ra lượt |
| `trip_id` | uuid | FK → `Trips` | có | Chuyến. rỗng với lượt quẹt xuống |
| `tap` | text |  | không | ON, OFF |
| `vehicle_plate` | text |  | có | Biển số xe, chụp lại lúc ghi. OFF ở đầu đọc: biển số của đầu đọc |
| `stop_seq` | integer |  | có | trạm POS báo |
| `stop_source` | text |  | có | GPS, MANUAL |
| `matched_on_id` | uuid | FK → `ScanLogs` | có | OFF: lượt lên được ghép; mỗi lượt lên tối đa một OFF đầu đọc và một OFF qua app |
| `method` | text |  | không | QR, NFC, CCCD, CASH, MANUAL_FREE, APP_GPS, COMPANION, CHILD_QR |
| `user_id` | uuid | FK → `Users` | có | Tài khoản bị trừ tiền; rỗng với vé lẻ, CCCD, lượt thủ công |
| `card_id` | uuid | FK → `PhysicalCards` | có | Thẻ NFC |
| `raw_card_uid` | text |  | có | chỉ khi mã thẻ chưa đăng ký |
| `child_pass_id` | uuid | FK → `ChildPasses` | có | chỉ CHILD_QR |
| `companion_of_id` | uuid | FK → `ScanLogs` | có | COMPANION: lượt của phụ huynh |
| `cccd_hash` | text |  | có | chỉ CCCD |
| `manual_reason` | text |  | có | chỉ MANUAL_FREE: UNDER_AGE, ELDERLY_VNEID, CCCD_UNREADABLE, VEHICLE_TRANSFER (không tính sản lượng), OTHER |
| `receipt_no` | text |  | có | vé lẻ |
| `qr_nonce` | text |  | có | QR: phát hiện một mã dùng trên hai xe |
| `qr_issued_at` | timestamptz |  | có | Giờ ghi trong mã QR |
| `scanned_at` | timestamptz |  | không | đã chỉnh lệch giờ |
| `lat` | double precision |  | có | Vĩ độ |
| `lng` | double precision |  | có | Kinh độ |
| `confirm_lat` | double precision |  | có | APP_GPS: lần đo 2 |
| `confirm_lng` | double precision |  | có | APP_GPS: kinh độ lần đo 2 |
| `gps_check` | text |  | có | APP_GPS: THREE_WAY, PHONE_ONLY |
| `bus_distance_m` | integer |  | có | APP_GPS: khoảng cách tới xe; rỗng với PHONE_ONLY |
| `exit_methods` | text |  | có | ON: cách xuống được bật lúc lên |
| `mode` | text |  | không | ONLINE, OFFLINE, PENDING |
| `pos_result` | text |  | có | GREEN, RED, YELLOW |
| `fare_charged` | integer |  | có | server, đủ 6 bước |
| `fare_rule_applied` | text |  | có | Bước quyết định giá, vd `PASS`, `TRANSFER` |
| `concession` | text |  | có | ON: ưu đãi đã áp lúc lên, NONE, ELDERLY, STUDENT; rỗng = dòng cũ, coi là NONE |
| `cap_fare` | integer |  | có | giá xét trần: bước 1 sau ưu đãi đối tượng; rỗng = không tính trần hoặc dòng cũ (dùng fare_charged) |
| `loss_reason` | text |  | có | UNKNOWN_CARD, DELETED_ACCOUNT, CARD_LOCKED, CHILD_OVER_LIMIT, DEVICE_REVOKED, CHILD_CODE_INVALID, CHILD_CODE_EXPIRED, COMPANION_OVER_LIMIT, PARENT_SCAN_NOT_FOUND; rỗng = không thất thu |
| `synced_at` | timestamptz |  | không | Lúc server nhận |

### `PosEvents`
Sự kiện POS gửi lên, kể cả bị từ chối; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `event_id` | uuid | PK | không | Khóa chính, chống ghi trùng khi gửi lại. UUIDv7 từ POS |
| `device_id` | uuid | FK → `Devices` | không | Máy |
| `shift_id` | uuid | FK → `Shifts` | có | Ca. rỗng khi bị từ chối vì ca lạ |
| `trip_id` | uuid |  | có | Chuyến. chuyến máy gửi; không có khóa ngoại |
| `seq` | bigint |  | không | Thứ tự trong chuỗi của máy. số thứ tự sự kiện của máy |
| `kind` | text |  | không | Loại sự kiện. SCAN, TRIP_START, TRIP_END |
| `payload` | text |  | không | Nội dung JSON máy đã ký. đúng chuỗi đã ký |
| `prev_hmac` | bytea |  | có | HMAC của sự kiện trước |
| `hmac` | bytea |  | không | HMAC của sự kiện này |
| `result_json` | jsonb |  | có | Trả lại khi máy gửi lại. kết quả đã trả cho POS |
| `status` | text |  | không | Trạng thái. ACCEPTED, REJECTED |
| `reject_code` | text |  | có | Mã từ chối |
| `occurred_at` | timestamptz |  | không | Giờ xảy ra. đã chỉnh lệch giờ |
| `received_at` | timestamptz |  | không | Lúc server nhận |

### `PendingExitRequests`
Yêu cầu xuống xe chờ lượt lên đồng bộ.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `exit_id` | uuid | PK | không | UUIDv7 từ app hành khách |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `device_id` | uuid | FK → `Devices` | không | Máy |
| `scan_on_id` | uuid |  | có | lượt lên chưa đồng bộ, có thể rỗng |
| `lat1` | double precision |  | không | Vĩ độ lần đo 1 |
| `lng1` | double precision |  | không | Kinh độ lần đo 1 |
| `accuracy1_m` | double precision |  | không | Sai số GPS lần đo 1, mét |
| `measured_at1` | timestamptz |  | không | Giờ đo lần 1 |
| `lat2` | double precision |  | không | Vĩ độ lần đo 2 |
| `lng2` | double precision |  | không | Kinh độ lần đo 2 |
| `accuracy2_m` | double precision |  | không | Sai số GPS lần đo 2, mét |
| `measured_at2` | timestamptz |  | không | Giờ đo lần 2 |
| `is_mocked` | boolean |  | không | Cờ vị trí giả lập từ thiết bị |
| `offline_samples` | jsonb |  | không | Các lần đo bổ sung khi chờ xe rời trạm |
| `signature` | text |  | có | chữ ký ECDSA P-256 của thiết bị khách |
| `status` | text |  | không | Trạng thái. PENDING, MATCHED, REJECTED, EXPIRED |
| `result_json` | jsonb |  | có | Kết quả xử lý cuối cùng |
| `matched_scan_on_id` | uuid | FK → `ScanLogs` | có | Lượt lên đã ghép |
| `expires_at` | timestamptz |  | không | Lúc hết hạn |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `processed_at` | timestamptz |  | có | Lúc xử lý xong |

### `ScanFareStates`
Cách tính hiện hành của lượt sau khi tính lại.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `scan_log_id` | uuid | PK, FK → `ScanLogs` | không | Lượt đi. lượt lên |
| `fare_rule` | text |  | không | bước quyết định giá sau khi tính lại |
| `cap_fare` | integer |  | không | giá xét trần sau khi tính lại; rỗng = không tính trần |
| `updated_at` | timestamptz |  | không | Lúc tính lại gần nhất |

### `ReviewFlags`
Dấu hiệu nghi vấn cần xem.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `kind` | text |  | không | Loại. CARD_TWO_BUSES, QR_TWO_BUSES, CCCD_TWO_BUSES, CHILD_TWO_BUSES, MANUAL_HIGH, CHAIN_GAP, APP_REFUND_HIGH, STOP_MISMATCH, EXIT_NOT_ON_ROUTE, MOCK_LOCATION, CHILD_OVER_LIMIT |
| `target_type` | text |  | không | CARD, USER, DEVICE, SHIFT, CHILD_PASS |
| `target_id` | uuid |  | không | Mã đối tượng, theo `target_type`; không có khóa ngoại |
| `scan_log_id` | uuid | FK → `ScanLogs` | có | Lượt đi. có thể rỗng |
| `evidence` | jsonb |  | không | Số liệu làm căn cứ |
| `status` | text |  | không | Trạng thái. OPEN, DISMISSED, CONFIRMED |
| `conclusion` | text |  | có | Kết luận của người xem |
| `reviewed_by` | uuid | FK → `Users` | có | Người duyệt |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `reviewed_at` | timestamptz |  | có | Lúc duyệt hoặc từ chối |
| `company_seen_by` | uuid | FK → `Users` | có | Quản lý đơn vị xác nhận đã xem. Quản lý đơn vị đã xem ca vi phạm |
| `company_seen_at` | timestamptz |  | có | Lúc Quản lý đơn vị bấm Đã xem. lúc bấm Đã xem |

### `Incidents`
Báo động SOS từ POS.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính. tạo trên POS, gửi lại không trùng |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị của xe |
| `shift_id` | uuid | FK → `Shifts` | không | Ca đang mở lúc bấm |
| `trip_id` | uuid |  | có | Chuyến. không khóa ngoại: chuyến có thể chưa đồng bộ |
| `user_id` | uuid | FK → `Users` | không | Người dùng. người bấm |
| `device_id` | uuid | FK → `Devices` | không | Máy POS đã bấm |
| `route_id` | uuid | FK → `Routes` | không | Tuyến đang chạy |
| `vehicle_plate` | text |  | không | Biển số xe |
| `kind` | text |  | không | Loại. UNSPECIFIED, ASSAULT, MEDICAL, FIRE, ACCIDENT, BREAKDOWN, OTHER |
| `lat` | double precision |  | có | Vĩ độ biết gần nhất |
| `lng` | double precision |  | có | Kinh độ biết gần nhất |
| `pressed_at` | timestamptz |  | không | giờ máy đã bù lệch |
| `received_at` | timestamptz |  | không | Lúc server nhận |
| `status` | text |  | không | Trạng thái. NEW, ACKNOWLEDGED, RESOLVED |
| `false_alarm` | boolean |  | không | Người bấm báo bấm nhầm. người bấm báo bấm nhầm |
| `acked_by` | uuid | FK → `Users` | có | Quản lý đã nhận |
| `acked_at` | timestamptz |  | có | Lúc nhận |
| `resolved_by` | uuid | FK → `Users` | có | Quản lý đã đóng |
| `resolved_at` | timestamptz |  | có | Lúc đóng |
| `resolution_note` | text |  | có | bắt buộc khi đóng |

### `ServiceFeedback`
Phản ánh dịch vụ của khách.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `number` | integer | UK | không | Số hiển thị cho khách |
| `user_id` | uuid | FK → `Users` | không | Người dùng. khách gửi |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải. đơn vị khai thác tuyến vào ngày xảy ra |
| `route_id` | uuid | FK → `Routes` | không | Tuyến |
| `kind` | text |  | không | Loại. ATTITUDE, SKIPPED_STOP, LOST_ITEM, OTHER |
| `vehicle_plate` | text |  | có | Biển số xe, chụp lại lúc ghi |
| `occurred_at` | timestamptz |  | không | Lúc xảy ra sự việc |
| `description` | text |  | không | Mô tả của người gửi |
| `status` | text |  | không | Trạng thái. OPEN, ANSWERED |
| `reply` | text |  | có | Câu trả lời, ghi một lần |
| `replied_by` | uuid | FK → `Users` | có | Quản lý đơn vị đã trả lời |
| `replied_at` | timestamptz |  | có | Lúc trả lời |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `BankDeposits`
Lần nộp tiền ca vào ngân hàng; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `company_id` | uuid | FK → `TransportCompanies` | không | Đơn vị vận tải |
| `amount` | integer |  | không | Số đã nộp. số đã nộp |
| `expected_amount` | integer |  | không | tổng tiền các ca lúc ghi |
| `deposited_on` | date |  | không | Ngày nộp ở ngân hàng |
| `proof_key` | text |  | không | tệp ảnh chứng từ |
| `note` | text |  | có | bắt buộc khi số lệch |
| `recorded_by` | uuid | FK → `Users` | không | Quản lý đơn vị đã ghi |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `BankDepositShifts`
Ca nằm trong một lần nộp.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `deposit_id` | uuid | PK, FK → `BankDeposits` | không | Lần nộp |
| `shift_id` | uuid | PK, FK → `Shifts` | không | Ca. một ca chỉ ở một phiếu còn hiệu lực |
| `amount` | integer |  | không | Tiền thực nhận của ca |
| `released` | boolean |  | không | Phiếu đã hủy, ca được trả lại. phiếu đã hủy, ca được ghi lại |

### `BankDepositVoids`
Phiếu nộp đã hủy; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `deposit_id` | uuid | PK, FK → `BankDeposits` | không | Phiếu bị hủy |
| `voided_by` | uuid | FK → `Users` | không | Quản lý đã hủy. khác người ghi phiếu |
| `reason` | text |  | không | Lý do hủy |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `SupportTicketMessages`
Trao đổi trong yêu cầu hỗ trợ; chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `ticket_id` | uuid | FK → `SupportTickets` | không | Yêu cầu hỗ trợ |
| `author_id` | uuid | FK → `Users` | không | Người viết |
| `from_it` | boolean |  | không | IT hỏi; ngược lại là người gửi |
| `body` | text |  | không | Nội dung |
| `created_at` | timestamptz |  | không | Lúc tạo |

### `Complaints`
Khiếu nại trừ tiền sai.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `number` | integer | UK | không | số hiện cho người dùng |
| `user_id` | uuid | FK → `Users` | không | Người dùng |
| `channel` | text |  | không | APP, COUNTER |
| `reason` | text |  | không | Lý do khách chọn |
| `description` | text |  | có | Mô tả của người gửi |
| `status` | text |  | không | Trạng thái. OPEN, WAITING_ADMIN, ACCEPTED, REJECTED |
| `reply` | text |  | có | Trả lời cho khách |
| `due_at` | timestamptz |  | có | Hạn xử lý |
| `refund_amount` | integer |  | có | Tiền hoàn, đồng |
| `handled_by` | uuid | FK → `Users` | có | Người xử lý |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `closed_at` | timestamptz |  | có | Lúc đóng |

### `ComplaintScans`
Lượt bị khiếu nại.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `complaint_id` | uuid | PK, FK → `Complaints` | không | Khiếu nại |
| `scan_log_id` | uuid | PK, FK → `ScanLogs` | không | Lượt đi |
| `is_open` | boolean |  | không | đồng bộ trạng thái khiếu nại, unique index khi TRUE |

### `OpsReferrals`
Việc Vé và khách hàng chuyển Khai thác xác minh từ khiếu nại.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `complaint_id` | uuid | FK → `Complaints` | không | Khiếu nại |
| `route_id` | uuid | FK → `Routes` | không | Tuyến |
| `kind` | text |  | không | Loại. FARE, STOP, SCHEDULE |
| `note` | text |  | không | Ghi chú không chứa dữ liệu cá nhân gửi Khai thác |
| `status` | text |  | không | Trạng thái. OPEN, ANSWERED |
| `created_by` | uuid | FK → `Users` | không | Người tạo hoặc soạn |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `answer` | text |  | có | Câu trả lời của Khai thác, ghi một lần |
| `answered_by` | uuid | FK → `Users` | có | Quản lý Khai thác đã trả lời |
| `answered_at` | timestamptz |  | có | Lúc Khai thác trả lời |

## Dùng chung (`core`)

### `ChangeRequests`
Thay đổi chờ Admin duyệt.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `kind` | text |  | không | Loại. FARE, POLICY, ROUTE, REFUND, COMPANY, PAYEE |
| `complaint_id` | uuid | FK → `Complaints` | có | Khiếu nại. chỉ REFUND |
| `company_id` | uuid | FK → `TransportCompanies` | có | Đơn vị vận tải. chỉ COMPANY |
| `target_key` | text |  | không | mục bị sửa, để không gửi hai yêu cầu chồng nhau |
| `before` | jsonb |  | có | Giá trị cũ |
| `after` | jsonb |  | không | Giá trị mới |
| `reason` | text |  | không | Lý do |
| `decision_no` | text |  | có | số quyết định của thành phố |
| `effective_from` | date |  | có | rỗng với REFUND |
| `created_by` | uuid | FK → `Users` | không | Người tạo hoặc soạn |
| `reviewed_by` | uuid | FK → `Users` | có | Người duyệt. khác created_by |
| `status` | text |  | không | Trạng thái. DRAFT, PENDING, APPROVED, REJECTED, CANCELLED |
| `reject_reason` | text |  | có | Lý do từ chối |
| `created_at` | timestamptz |  | không | Lúc tạo |
| `reviewed_at` | timestamptz |  | có | Lúc duyệt hoặc từ chối |
| `notice` | jsonb |  | không | nội dung thông báo để nhắc vào ngày hiệu lực |
| `reminded_at` | timestamptz |  | không | đã nhắc; mỗi yêu cầu một lần |

### `AuditLogs`
Nhật ký thao tác, chỉ thêm.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `id` | uuid | PK | không | Khóa chính |
| `actor_id` | uuid | FK → `Users` | có | Người thao tác; rỗng = hệ thống |
| `action` | text |  | không | Việc đã làm |
| `entity` | text |  | không | Loại đối tượng |
| `entity_id` | uuid |  | có | Mã đối tượng |
| `before` | jsonb |  | có | Giá trị cũ |
| `after` | jsonb |  | có | Giá trị mới |
| `reason` | text |  | có | Lý do. bắt buộc với tra cứu khách, khóa, điều chỉnh |
| `reference` | text |  | có | mã khiếu nại, yêu cầu hỗ trợ... |
| `at` | timestamptz |  | không | Lúc thao tác |

### `ExpiryReminders`
Chống gửi trùng nhắc hết hạn.

| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |
|---|---|---|---|---|
| `user_id` | uuid | PK, FK → `Users` | không | Người dùng |
| `kind` | text | PK | không | Loại. STUDENT_EXPIRE, CHILD_EXPIRE |
| `target_id` | uuid | PK | không | Mã đối tượng nhắc hết hạn |
| `expiry_date` | date | PK | không | Ngày hết hạn tương ứng |
| `sent_at` | timestamptz |  | không | Lúc đã gửi nhắc |

## Ràng buộc nhiều cột
Đặt ở database, không chỉ ở code. Quy tắc gốc nằm ở docs được dẫn; ở đây chỉ nói ràng buộc đặt vào bảng nào.

| Bảng | Ràng buộc | Quy tắc gốc |
|---|---|---|
| `Users` | `approved_by` khác `created_by` | [03-rbac](../03-rbac/README.md) |
| `UserRoles` | `scope` bắt buộc với `MANAGER`, rỗng với vai trò khác | [03-rbac](../03-rbac/README.md) |
| `Routes` | (`network`, `ref`) không trùng | [05-database](README.md) |
| `RouteStops`, `ContractRoutes` | Khoảng ngày không chồng nhau trên cùng tuyến (và chiều, thứ tự) | [company-onboarding](../04-functions/company-onboarding.md) |
| `RouteVersions`, `FareGroupPrices`, `FareStopBands`, `PassPrices`, `TimeBands`, `FarePolicies`, `PayRates` | Khoảng ngày không chồng nhau trên cùng đối tượng; bản đã tới ngày hiệu lực thì chỉ được đóng `valid_to`, không sửa giá trị | [change-approval](../04-functions/change-approval.md) |
| `PassPrices` | `fare_group_id` bắt buộc với `MONTH_ROUTE`; loại khác được để trống | [đặc tả mục 5](../00-dac-ta-tong-quan.md) |
| `Passes` | `cancelled_at` và `activated_at` không cùng có giá trị; mỗi vé tối đa một bút toán `PASS_REFUND` | [đặc tả mục 5](../00-dac-ta-tong-quan.md) |
| `Shifts` | Mỗi người tối đa một ca `OPEN`; `received_by` khác `user_id`; `resolved_by` khác `received_by` và `user_id`; có `force_closed_by` thì phải có `force_close_reason` và không được `RECONCILED` | [shift-reconciliation](../04-functions/shift-reconciliation.md) |
| `ShiftAssignments` | Mỗi xe, mỗi khung giờ đúng một `pos_holder` | [staff-app](../04-functions/staff-app.md) |
| `ScanLogs` | (`device_id`, `device_seq`) không trùng; chỉ `matched_on_id` được sửa | [offline-sync](../04-functions/offline-sync.md) |
| `PosEvents` | (`device_id`, `seq`) không trùng; chỉ thêm | [offline-sync](../04-functions/offline-sync.md) |
| `PaymentOrders` | (`wallet_id`, `idempotency_key`) không trùng | [moc-1](../06-api/moc-1.md) |
| `ChangeRequests` | `reviewed_by` khác `created_by`; mỗi `target_key` tối đa một yêu cầu `PENDING` | [change-approval](../04-functions/change-approval.md) |
| `CardApplications` | `reviewed_by` khác `received_by` | [concession-application](../04-functions/concession-application.md) |
| `Devices` | Mỗi xe tối đa một `EXIT_READER` đang `ACTIVE`; mỗi khách tối đa một `PASSENGER_PHONE` đang `ACTIVE`; mỗi `public_key` tối đa một máy nghiệp vụ (`POS`, `EXIT_READER`, `COUNTER`) chưa thu hồi | [device-enrollment](../04-functions/device-enrollment.md), [dynamic-qr](../04-functions/dynamic-qr.md) |
| `ComplaintScans` | Mỗi lượt tối đa một khiếu nại đang mở (kiểm ở code trong cùng giao dịch, vì phụ thuộc trạng thái ở bảng khác) | [complaint](../04-functions/complaint.md) |
| `PayBonusRules` | `valid_from` là ngày đầu tháng; `threshold > 0`, `amount > 0`; chỉ thêm và đóng `valid_to`, không xóa | [staff-app](../04-functions/staff-app.md) |
| `PayAdjustments` | `month` là ngày đầu tháng; `reviewed_by` và `voided_by` khác `created_by`; `CORRECTION` âm và bắt buộc `corrects_id`, loại khác dương; chỉ cập nhật cột duyệt và hủy, không xóa | [staff-app](../04-functions/staff-app.md) |
| `OpsReferrals` | Mỗi khiếu nại tối đa một dòng `OPEN`; `ANSWERED` bắt buộc có `answer`, `answered_by`, `answered_at`; `tb_app` không có quyền xóa và chỉ sửa cột trả lời | [complaint](../04-functions/complaint.md) |
| Mọi cột tiền | Số nguyên, đồng; chỉ `WalletTransactions.amount` và `PayAdjustments.amount` (`CORRECTION`) được âm | [05-database](README.md) |
