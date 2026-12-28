# ERD (server, PostgreSQL)

Trạng thái: bản đầu đủ cột (2026-12-20); đổi `FareZones` sang `FareStopBands`, thêm đầu đọc cửa ra và cột quẹt xuống (2026-12-21); đơn vị vận tải, vai trò mới, duyệt thay đổi, đơn giá lương (2026-12-22); phiên, OTP, thông báo, lệnh nạp, nghi vấn, độ đông theo giao diện (2026-12-22). rà lại khóa chính, quan hệ và cột còn thiếu (2026-12-22); thêm `PosEvents` và cột chống gửi trùng, phiếu kết ca (2026-12-23); triển khai DB02 cho BE07 & BE13 qua migration `0008`–`0009` (2026-12-23). Từng cột nghĩa là gì: [từ điển dữ liệu](../../05-database/tu-dien-du-lieu.md). Danh sách bảng và quyết định: [đặc tả mục 7](../../00-dac-ta-tong-quan.md); ghi chú thiết kế: [05-database](../../05-database/README.md).

Quy ước: khóa chính `id` (UUID; `ScanLogs.id` là UUIDv7 do POS sinh); tiền là số nguyên (đồng); thời gian `timestamptz`.

```mermaid
erDiagram
    Users ||--|| Wallets : "có"
    Users ||--o{ UserRoles : "giữ"
    Users ||--o{ Devices : "đăng ký (điện thoại)"
    Users ||--o{ PhysicalCards : "sở hữu"
    Users |o--o{ PhysicalCards : "quản lý hộ"
    Users ||--o{ Passes : "mua"
    Users ||--o{ CardApplications : "nộp"
    Users ||--o{ Complaints : "gửi"
    SupportTickets ||--o{ SupportTicketMessages : "trao đổi"
    Users ||--o{ ServiceFeedback : "phản ánh"
    TransportCompanies ||--o{ BankDeposits : "nộp"
    BankDeposits ||--o{ BankDepositShifts : "gồm"
    BankDeposits ||--o| BankDepositVoids : "bị hủy"
    Shifts ||--o{ BankDepositShifts : "được nộp"
    TransportCompanies ||--o{ ServiceFeedback : "trả lời"
    Routes ||--o{ ServiceFeedback : "về tuyến"
    Wallets ||--o{ WalletTransactions : "sổ cái"
    Devices ||--o{ Shifts : "mở ca trên"
    Users ||--o{ ShiftAssignments : "được phân"
    Routes |o--o{ ShiftAssignments : ""
    Users ||--o{ Shifts : "làm"
    Routes |o--o{ Shifts : ""
    Shifts ||--o{ Trips : "gồm"
    Trips |o--o{ ScanLogs : "gồm"
    Trips |o--o{ VehiclePositions : "vị trí xe"
    Trips ||--o{ ExitSignals : "khách báo xuống"
    ScanLogs ||--o| ExitSignals : "của lượt lên"
    Users ||--o{ PickupRequests : "báo xe đón"
    PickupRequests ||--o{ PickupRequestLines : "tuyến được báo"
    Routes ||--o{ PickupRequestLines : ""
    PickupRequests ||--o{ PickupRequestBuses : "xe chưa qua trạm"
    Trips ||--o{ PickupRequestBuses : ""
    Routes ||--o{ RouteShapes : "đường chạy"
    Shifts |o--o{ WalletTransactions : "thu chi tiền mặt"
    PhysicalCards |o--o{ ScanLogs : ""
    Users |o--o{ ScanLogs : ""
    ScanLogs |o--o{ WalletTransactions : "sinh bút toán"
    Complaints ||--o{ ComplaintScans : "gồm"
    ScanLogs ||--o{ ComplaintScans : "bị khiếu nại"
    Users ||--o{ Sessions : "đăng nhập"
    Users ||--o{ TrustedBrowsers : "nhớ trình duyệt"
    Users ||--o{ LoginAttempts : "đăng nhập sai"
    Users ||--o{ RecordAttachments : "gửi ảnh"
    Devices |o--o{ Sessions : "trên máy"
    Users |o--o{ OtpChallenges : "xác nhận"
    Users ||--o{ Notifications : "nhận"
    Wallets ||--o{ PaymentOrders : "nạp qua cổng"
    PaymentOrders |o--o| WalletTransactions : "thành công thì ghi sổ"
    ReviewFlags }o--o| ScanLogs : "lượt nghi vấn"
    ShiftAssignments |o--o| Shifts : "mở thành ca"
    Trips ||--o| TripOccupancy : "độ đông"
    ScanLogs |o--o| TripRatings : "khách đánh giá"
    Complaints |o--o| WalletTransactions : "hoàn tiền"
    Routes ||--o{ RouteVersions : "cách tính theo kỳ"
    FareGroups ||--o{ RouteVersions : "nhóm giá"
    FareGroups ||--o{ FareGroupPrices : "giá gốc theo kỳ"
    FareGroups |o--o{ PassPrices : "giá vé kỳ"
    FareGroups |o--o{ Passes : "phạm vi"
    FareGroups ||--o{ FareStopBands : "bậc số trạm"
    Routes ||--o{ RouteStops : ""
    Stops ||--o{ RouteStops : ""
    ScanLogs |o--o{ ScanLogs : "lượt xuống ghép lượt lên"
    Passes ||--o{ PassRoutes : "phủ"
    Routes ||--o{ PassRoutes : ""
    Routes ||--o{ Timetables : "lịch chạy"
    Timetables ||--o{ PlannedTrips : "sinh"
    ShiftAssignments ||--o{ ShiftAssignmentTrips : ""
    PlannedTrips ||--o{ ShiftAssignmentTrips : ""
    PlannedTrips |o--o{ Trips : "kế hoạch so với thực tế"
    Users ||--o{ StaffAbsences : "nghỉ"
    Users ||--o{ SupportTickets : "báo lỗi"
    Devices |o--o{ SupportTickets : "máy liên quan"
    TransportCompanies |o--o{ Users : "nhân viên"
    TransportCompanies ||--o{ CompanyContracts : "ký"
    CompanyContracts ||--o{ ContractRoutes : "giao tuyến"
    Routes ||--o{ ContractRoutes : ""
    TransportCompanies ||--o{ Vehicles : "có xe"
    TransportCompanies |o--o{ ChangeRequests : "hồ sơ"
    TransportCompanies ||--o{ Routes : "khai thác"
    TransportCompanies |o--o{ Devices : "sở hữu"
    TransportCompanies ||--o{ Shifts : "của đơn vị"
    Devices ||--o{ ScanLogs : "ghi"
    Devices ||--o{ PosEvents : "gửi"
    Shifts ||--o{ PosEvents : "gồm sự kiện"
    Passes |o--o{ WalletTransactions : "mua, hoàn"
    TransportCompanies ||--o{ ShiftAssignments : "của đơn vị"
    TransportCompanies ||--o{ PayRates : "đơn giá"
    TransportCompanies ||--o{ PayBonusRules : "mốc thưởng"
    TransportCompanies ||--o{ PayAdjustments : "khoản riêng"
    Users ||--o{ PayAdjustments : "nhận khoản"
    PayAdjustments |o--o{ PayAdjustments : "điều chỉnh giảm"
    Users ||--o{ ChangeRequests : "soạn"
    Users |o--o{ ChangeRequests : "duyệt"
    ChangeRequests ||--o| PayeeAccounts : "duyệt xong"
    Complaints |o--o| ChangeRequests : "hoàn vượt ngưỡng"
    Complaints ||--o{ OpsReferrals : "chuyển Khai thác"
    Routes ||--o{ OpsReferrals : "tuyến liên quan"
    ReviewFlags |o--o{ SupportTickets : "kiểm tra máy"
    Shifts |o--o{ Shifts : "nhận bàn giao"

    Users ||--o{ ChildPasses : "phụ huynh tạo"
    ChildPasses |o--o{ ScanLogs : "lượt của trẻ"
    ScanLogs |o--o{ ScanLogs : "trẻ đi kèm"
    Users ||--o{ PendingExitRequests : "xuống chờ ghép"
    Devices ||--o{ PendingExitRequests : "ký yêu cầu"
    ScanLogs |o--o{ PendingExitRequests : "ghép lượt lên"
    Users ||--o{ ExpiryReminders : "nhắc hết hạn"
    ScanLogs ||--o| ScanFareStates : "cách tính hiện hành"

    Sessions {
        uuid id PK "mã phiên trong JWT"
        uuid user_id FK
        uuid device_id FK "rỗng với trình duyệt"
        string client "passenger | pos | counter | staff | admin"
        string device_label "vd Chrome trên Windows"
        bytes refresh_hash
        timestamptz created_at
        timestamptz last_seen_at
        timestamptz expires_at
        timestamptz revoked_at
        uuid revoked_by FK
        inet ip_address "lấy sau nginx"
    }
    TrustedBrowsers {
        uuid id PK
        uuid user_id FK
        bytes token_hash UK "HMAC-SHA256 của token 256 bit trong cookie"
        string device_label "vd Chrome trên Windows"
        inet ip_address "lấy sau nginx"
        timestamptz created_at
        timestamptz last_used_at
        timestamptz expires_at "hạn 30 ngày, không tự gia hạn"
        timestamptz revoked_at
        string revoked_reason
    }
    LoginAttempts {
        uuid id PK
        uuid user_id FK "chỉ khi khớp tài khoản có thật"
        string client "pos | counter | staff | admin"
        string reason "mã lỗi, không lưu mật khẩu"
        inet ip_address
        string device_label
        timestamptz created_at
    }
    RecordAttachments {
        uuid id PK
        string entity_type "SUPPORT_TICKET | SUPPORT_TICKET_MESSAGE | COMPLAINT | STAFF_ABSENCE"
        uuid entity_id "mã bản ghi theo entity_type, không có khóa ngoại"
        string storage_key "tệp trên đĩa, chỉ tải qua API có kiểm quyền"
        string content_type "image/jpeg | image/png | image/webp"
        int byte_size
        uuid uploaded_by FK
        timestamptz created_at
    }
    OtpChallenges {
        uuid id PK
        uuid user_id FK "rỗng khi đăng ký mới"
        string phone
        string purpose "LOGIN | RESET_PASSWORD | CHANGE_DEVICE | REPORT_LOST | CARD_ISSUE | REPLACE_CARD | LOOKUP"
        bytes code_hash
        int attempts
        timestamptz expires_at
        timestamptz used_at
        json consumed_ops "thao tác quầy đã dùng mã; mỗi thao tác một lần"
    }
    Notifications {
        uuid id PK
        uuid user_id FK
        string kind
        string title
        string body
        json data "màn cần mở"
        timestamptz created_at
        timestamptz read_at
    }
    PaymentOrders {
        uuid id PK
        string code UK "mã giao dịch hiện cho khách"
        uuid wallet_id FK
        string gateway "MOMO | VNPAY | VIETQR"
        int amount
        string status "PENDING | SUCCEEDED | FAILED"
        string idempotency_key "không trùng trong một ví"
        string gateway_tx_id UK "mã giao dịch của cổng"
        string failure_reason
        timestamptz created_at
        timestamptz settled_at
    }
    VehiclePositions {
        uuid id PK
        uuid trip_id FK "rỗng nếu đầu đọc gửi mà chưa biết chuyến"
        uuid device_id FK "đầu đọc cửa ra hoặc POS"
        string vehicle_plate
        float lat
        float lng
        float accuracy_m
        timestamptz recorded_at "đã chỉnh lệch giờ; xóa sau 35 ngày"
    }
    ExitSignals {
        uuid id PK "UUIDv7 từ app hành khách"
        uuid scan_on_id FK, UK "lượt lên; mỗi lượt một tín hiệu"
        uuid trip_id FK
        int stop_seq "trạm gần khách lúc bấm; rỗng nếu không rõ"
        timestamptz created_at "xóa sau 35 ngày"
        timestamptz delivered_at "lúc POS nhận lần đầu; rỗng = chưa nhận"
    }
    PickupRequests {
        uuid id PK "UUIDv7 từ app hành khách"
        uuid user_id FK "mỗi người tối đa một yêu cầu chưa đóng"
        timestamptz created_at "xóa sau 35 ngày"
        timestamptz expires_at
        timestamptz closed_at "rỗng = chưa đóng"
        string close_reason "BOARDED | CANCELLED | LEFT_STOP | REPLACED | EXPIRED"
    }
    PickupRequestLines {
        uuid request_id PK, FK
        uuid route_id PK, FK
        string direction PK "OUT | BACK"
        int line_no "0 = tuyến khách đã chọn"
        int stop_seq "trạm lên của tuyến này"
        string stop_name
    }
    PickupRequestBuses {
        uuid request_id PK, FK
        uuid trip_id PK, FK
        int stops_away "xe còn cách mấy trạm"
        timestamptz seen_at "lần POS hỏi gần nhất"
    }
    Places {
        uuid id PK
        string source "OVERTURE"
        string source_ref UK "mã địa điểm ở nguồn"
        string name
        string name_search "tên không dấu, chữ thường, để tìm"
        string address
        string address_search "địa chỉ không dấu, chữ thường, để tìm"
        string category
        float lat
        float lng
        float confidence "độ tin cậy của nguồn, 0-1"
        string data_release "bản phát hành đã nạp"
    }
    RouteShapes {
        uuid route_id PK, FK
        string direction PK "OUT | BACK"
        date valid_from PK
        date valid_to
        json path "mảng [lat, lng] theo chiều chạy"
    }
    Incidents {
        uuid id PK "tạo trên POS, gửi lại không trùng"
        uuid company_id FK
        uuid shift_id FK
        uuid trip_id "không khóa ngoại: chuyến có thể chưa đồng bộ"
        uuid user_id FK "người bấm"
        uuid device_id FK
        uuid route_id FK
        string vehicle_plate
        string kind "UNSPECIFIED | ASSAULT | MEDICAL | FIRE | ACCIDENT | BREAKDOWN | OTHER"
        float lat
        float lng
        timestamptz pressed_at "giờ máy đã bù lệch"
        timestamptz received_at
        string status "NEW | ACKNOWLEDGED | RESOLVED"
        bool false_alarm "người bấm báo bấm nhầm"
        uuid acked_by FK
        timestamptz acked_at
        uuid resolved_by FK
        timestamptz resolved_at
        string resolution_note "bắt buộc khi đóng"
    }
    ServiceFeedback {
        uuid id PK
        bigint number UK
        uuid user_id FK "khách gửi"
        uuid company_id FK "đơn vị khai thác tuyến vào ngày xảy ra"
        uuid route_id FK
        string kind "ATTITUDE | SKIPPED_STOP | LOST_ITEM | OTHER"
        string vehicle_plate
        timestamptz occurred_at
        string description
        string status "OPEN | ANSWERED"
        string reply
        uuid replied_by FK
        timestamptz replied_at
        timestamptz created_at
    }
    BankDeposits {
        uuid id PK
        uuid company_id FK
        int amount "số đã nộp"
        int expected_amount "tổng tiền các ca lúc ghi"
        date deposited_on
        string proof_key "tệp ảnh chứng từ"
        string note "bắt buộc khi số lệch"
        uuid recorded_by FK
        timestamptz created_at
    }
    BankDepositShifts {
        uuid deposit_id PK, FK
        uuid shift_id PK, FK "một ca chỉ ở một phiếu còn hiệu lực"
        int amount
        bool released "phiếu đã hủy, ca được ghi lại"
    }
    BankDepositVoids {
        uuid deposit_id PK, FK
        uuid voided_by FK "khác người ghi phiếu"
        string reason
        timestamptz created_at
    }
    SupportTicketMessages {
        uuid id PK
        uuid ticket_id FK
        uuid author_id FK
        bool from_it "IT hỏi; ngược lại là người gửi"
        string body
        timestamptz created_at
    }
    ReviewFlags {
        uuid id PK
        string kind "CARD_TWO_BUSES | QR_TWO_BUSES | CCCD_TWO_BUSES | CHILD_TWO_BUSES | MANUAL_HIGH | CHAIN_GAP | APP_REFUND_HIGH | STOP_MISMATCH | EXIT_NOT_ON_ROUTE | MOCK_LOCATION | CHILD_OVER_LIMIT"
        string target_type "CARD | USER | DEVICE | SHIFT | CHILD_PASS"
        uuid target_id
        uuid scan_log_id FK "có thể rỗng"
        json evidence
        string status "OPEN | DISMISSED | CONFIRMED"
        string conclusion
        uuid reviewed_by FK
        timestamptz created_at
        timestamptz reviewed_at
        uuid company_seen_by FK "Quản lý đơn vị đã xem ca vi phạm"
        timestamptz company_seen_at "lúc bấm Đã xem"
    }
    ComplaintScans {
        uuid complaint_id PK, FK
        uuid scan_log_id PK, FK
        bool is_open "đồng bộ trạng thái khiếu nại, unique index khi TRUE"
    }
    TripOccupancy {
        uuid trip_id PK, FK
        int boarded "số lượt lên"
        int exited "số lượt xác nhận xuống"
        timestamptz updated_at
    }
    TripRatings {
        uuid scan_log_id PK, FK
        string crowd "LOW | MEDIUM | HIGH"
        int stars "1-5, có thể rỗng"
        timestamptz created_at
    }
    ChildPasses {
        uuid id PK
        uuid guardian_user_id FK
        string display_name
        date birth_date
        int qr_version "tăng khi đổi mã"
        string status "ACTIVE | LOCKED | EXPIRED"
        date valid_until "sinh nhật 16 tuổi"
    }
    TransportCompanies {
        uuid id PK
        string name
        string business_code UK "mã số doanh nghiệp"
        string address
        string legal_representative
        string license_no UK "giấy phép kinh doanh vận tải"
        date license_issued_at
        string license_issuer
        string license_document_url
        string status "PENDING | ACTIVE | SUSPENDED | TERMINATED"
        string status_reason
    }
    CompanyContracts {
        uuid id PK
        uuid company_id FK
        string contract_no UK
        string award_type "TENDER | ORDER"
        string decision_no "quyết định trúng thầu hoặc đặt hàng"
        date starts_on
        date ends_on
        string document_url
    }
    ContractRoutes {
        uuid contract_id PK, FK
        uuid route_id PK, FK
        date valid_from PK
        date valid_to "không chồng ngày với hợp đồng khác trên cùng tuyến"
    }
    Vehicles {
        uuid id PK
        uuid company_id FK
        string plate UK "biển số"
        int seats
        string badge_no "phù hiệu XE BUÝT"
        date badge_expires_on
        string status "ACTIVE | INACTIVE"
    }
    PayeeAccounts {
        bigint seq PK "dòng mới nhất là tài khoản đang dùng"
        string bank_bin "mã ngân hàng NAPAS"
        string account_number
        string account_name
        uuid change_request_id FK, UK "yêu cầu đã được duyệt"
        timestamptz created_at
    }
    ChangeRequests {
        uuid id PK
        string kind "FARE | POLICY | ROUTE | REFUND | COMPANY | PAYEE"
        uuid complaint_id FK "chỉ REFUND"
        uuid company_id FK "chỉ COMPANY"
        string target_key "mục bị sửa, để không gửi hai yêu cầu chồng nhau"
        json before
        json after
        string reason
        string decision_no "số quyết định của thành phố"
        date effective_from "rỗng với REFUND"
        uuid created_by FK
        uuid reviewed_by FK "khác created_by"
        string status "DRAFT | PENDING | APPROVED | REJECTED | CANCELLED"
        string reject_reason
        timestamptz created_at
        timestamptz reviewed_at
        json notice "nội dung thông báo để nhắc vào ngày hiệu lực"
        timestamptz reminded_at "đã nhắc; mỗi yêu cầu một lần"
    }
    PayRates {
        uuid id PK
        uuid company_id FK
        string duty "DRIVER | ATTENDANT | CASHIER"
        string unit "TRIP | HOUR"
        int rate
        date valid_from
        date valid_to
        timestamptz created_at "cùng ngày hiệu lực thì bản tạo sau thắng"
    }
    PayBonusRules {
        uuid id PK
        uuid company_id FK
        string duty "DRIVER | ATTENDANT | CASHIER"
        string metric "TRIPS | DAYS"
        int threshold "mốc chuyến hoặc ngày công"
        int amount "đồng mỗi chuyến (TRIPS) hoặc cộng một lần (DAYS)"
        date valid_from "ngày đầu tháng"
        date valid_to
        uuid created_by FK
        timestamptz created_at
    }
    PayAdjustments {
        uuid id PK
        uuid company_id FK
        uuid user_id FK
        date month "ngày đầu tháng"
        string kind "ALLOWANCE | BONUS | BACKPAY | CORRECTION"
        int amount "dương; riêng CORRECTION âm"
        string reason
        uuid corrects_id FK "khoản đã duyệt bị trừ lại"
        string status "PENDING | APPROVED | REJECTED | WITHDRAWN | VOIDED"
        uuid created_by FK
        timestamptz created_at
        uuid reviewed_by FK
        timestamptz reviewed_at
        string review_note
        uuid voided_by FK
        timestamptz voided_at
        string void_reason
    }

    Users {
        uuid id PK
        string phone UK "bắt buộc"
        string username UK "chỉ nhân viên, quản lý"
        string password_hash "rỗng với khách (đăng nhập OTP)"
        string pending_phone "chờ Quản lý đơn vị xác nhận"
        uuid pending_phone_by FK
        timestamptz pending_phone_requested_at "lúc IT đề nghị đổi số"
        string full_name
        uuid company_id FK "nhân viên của đơn vị; rỗng: khách, người của Trung tâm"
        string cccd_hash UK "có thể rỗng"
        int birth_year
        string concession "NONE | ELDERLY | STUDENT"
        date concession_until "HSSV: 30/9"
        timestamptz concession_since "ngày kích hoạt ưu đãi; rỗng: chưa ghi nhận"
        bool ekyc_verified
        string ekyc_status "NONE | AUTO_APPROVED | PENDING_REVIEW | APPROVED | REVOKED"
        string ekyc_revoked_reason "giữ tới khi được duyệt lại"
        uuid ekyc_reviewed_by FK
        timestamptz ekyc_reviewed_at
        timestamptz ekyc_submitted_at
        date birth_date
        string hometown
        string cccd_front_image_url "tên tệp, chỉ tải qua API"
        string cccd_back_image_url
        string cccd_selfie_image_url
        string status "PENDING (chờ kích hoạt nhân viên hoặc dữ liệu cũ chờ Admin thứ hai) | ACTIVE | LOCKED | DELETED (ẩn danh)"
        uuid created_by FK
        uuid approved_by FK "khác created_by"
        timestamptz created_at
    }
    UserRoles {
        uuid user_id FK
        string role "PASSENGER | CREW | CASHIER | MANAGER | IT | ADMIN"
        string scope "COMPANY | CENTER_OPS | CENTER_CARE, chỉ MANAGER; bảng không có khóa chính, duy nhất theo (user_id, role, scope)"
    }
    Devices {
        uuid id PK
        string kind "PASSENGER_PHONE | POS | EXIT_READER | COUNTER | STAFF_PHONE"
        string name "vd POS-014"
        string status "PENDING | ACTIVE | SUSPENDED | REJECTED | REVOKED; máy khách và App Nhân viên: ACTIVE ngay"
        uuid approved_by FK "IT đơn vị; Quản lý đơn vị khi khẩn cấp"
        timestamptz approved_at
        string decision_note "bắt buộc khi từ chối hoặc duyệt khẩn cấp"
        timestamptz enrolled_at
        timestamptz last_used_at
        bytes hmac_key_enc "POS, EXIT_READER; mã hóa"
        uuid user_id FK "PASSENGER_PHONE, STAFF_PHONE"
        uuid company_id FK "rỗng với điện thoại cá nhân"
        string vehicle_plate "chỉ EXIT_READER (POS cầm tay không gắn xe)"
        string counter_location "chỉ COUNTER"
        bytes public_key "ECDSA P-256, máy tự sinh khi đăng nhập lần đầu"
        timestamptz cert_expires_at
        timestamptz revoked_at
        bool suspicious "chuỗi băm đứt"
        bigint last_seq "số thứ tự sự kiện cuối"
        bytes last_hmac "HMAC của sự kiện cuối, để kiểm chuỗi"
        bigint revoke_version "đồng bộ danh sách thu hồi xuống POS"
        string pairing_code "mã 6 ký tự rút từ khóa công khai"
        string attached_to "vị trí gắn máy (vd Kho chung, biển số)"
        uuid enrolled_by_user_id FK "người đăng nhập lần đầu tạo yêu cầu"
        timestamptz enrollment_expires_at "hạn 24 giờ của yêu cầu duyệt máy"
        timestamptz enrollment_claimed_at "đánh dấu claim đã cấp token một lần"
        bool approved_in_emergency "true khi Quản lý đơn vị duyệt khẩn cấp"
        timestamptz status_reported_at "lúc POS báo tình trạng"
        string app_version
        smallint battery_pct
        int pending_count "lượt chưa đồng bộ"
        timestamptz suspended_at "lúc IT tạm khóa; mở khóa thì rỗng"
        bigint blacklist_version "bản danh sách chặn máy đang giữ"
        bigint clock_offset_ms "giờ server trừ giờ máy"
    }
    DeviceChallenges {
        uuid id PK
        uuid user_id FK "rỗng với challenge POS công khai"
        string client "passenger | pos | counter | staff"
        bytes public_key_hash "ràng buộc nonce với khóa công khai"
        string nonce UK "ngẫu nhiên, dùng một lần"
        timestamptz expires_at
        timestamptz used_at
        timestamptz created_at
    }
    Wallets {
        uuid id PK
        uuid user_id FK, UK
        int debt_balance "cache, tính từ sổ cái"
    }
    WalletTransactions {
        uuid id PK
        uuid wallet_id FK
        string type "TOPUP | CASH_TOPUP | FARE | FARE_ADJUST_REFUND | FARE_ADJUST_CHARGE (thu lại, tính lại) | DEBT | DEBT_REPAY | COMPLAINT_REFUND | CARD_DEPOSIT | DEPOSIT_REFUND | CARD_RETURN_REFUND | PASS_PURCHASE | PASS_REFUND"
        int amount "âm = trừ"
        uuid scan_log_id FK
        uuid shift_id FK "giao dịch tiền mặt"
        uuid complaint_id FK
        uuid payment_order_id FK "TOPUP"
        uuid pass_id FK "PASS_PURCHASE, PASS_REFUND"
        string idempotency_key UK
        timestamptz created_at
    }
    PhysicalCards {
        uuid id PK
        string uid UK "mã thẻ, là mã định danh"
        uuid owner_user_id FK "bắt buộc"
        uuid managed_by_user_id FK
        string card_type "STANDARD | CONCESSION"
        date expiry_date
        int deposit_amount
        string status "ACTIVE | LOCKED | RETURNED"
        timestamptz locked_at
        timestamptz issued_at "ngày phát, trống nếu không rõ"
    }
    Passes {
        uuid id PK
        uuid user_id FK
        string kind "DAY | WEEK | MONTH_ROUTE | MONTH_ALL"
        int price
        timestamptz purchased_at
        timestamptz activated_at
        timestamptz activate_before "mua + số ngày cấu hình, mặc định 30"
        timestamptz valid_until
        uuid fare_group_id FK "chụp lại lúc mua; rỗng = không giới hạn theo nhóm giá"
        timestamptz cancelled_at "chỉ hủy được khi chưa kích hoạt"
    }
    PassRoutes {
        uuid pass_id PK, FK
        uuid route_id PK, FK
    }
    Routes {
        uuid id PK
        string network "khóa cùng ref"
        string ref
        string name
        uuid company_id FK "đơn vị đang khai thác, theo ContractRoutes còn hạn"
        string exit_methods_suspended "APP, READER đang bị tắt khẩn cấp; có hiệu lực ngay, bật lại phải qua duyệt"
    }
    RouteVersions {
        uuid id PK
        uuid route_id FK
        uuid fare_group_id FK
        string fare_mode "FLAT | STOP_COUNT"
        string exit_methods "tập con của APP, READER; NONE = tắt hết; rỗng = theo mặc định"
        string name "tên tuyến mới từ valid_from; rỗng = không đổi tên"
        date valid_from
        date valid_to
    }
    Stops {
        uuid id PK
        string osm_id
        string name
        float lat
        float lng
    }
    RouteStops {
        uuid route_id PK, FK
        uuid stop_id FK
        string direction PK "OUT | BACK"
        int seq PK "dùng để đếm số trạm"
        date valid_from PK
        date valid_to
    }
    FareGroups {
        uuid id PK
        string name UK "Nội thành, Ngoại thành..."
    }
    FareGroupPrices {
        uuid id PK
        uuid fare_group_id FK
        int base_fare
        date valid_from
        date valid_to
    }
    PassPrices {
        uuid id PK
        string kind "DAY | WEEK | MONTH_ROUTE | MONTH_ALL"
        uuid fare_group_id FK "MONTH_ROUTE: nhóm giá của tuyến; loại khác: rỗng = mọi tuyến, có = chỉ tuyến của nhóm"
        int price
        date valid_from
        date valid_to
    }
    FareStopBands {
        uuid id PK
        uuid fare_group_id FK
        int from_stops
        int to_stops "rỗng = trở lên"
        int fare
        date valid_from
        date valid_to
    }
    TimeBands {
        uuid id PK
        time start_time
        time end_time
        int discount_percent "thấp điểm -20%"
        date valid_from
        date valid_to
    }
    FarePolicies {
        uuid id PK
        string key "TRANSFER_MINUTES | CAP_DAY_ENABLED | CAP_WEEK_ENABLED | CAP_DAY_RIDES | CAP_WEEK_RIDES | PASS_ACTIVATE_DAYS | STUDENT_PERCENT | CARD_DEPOSIT | CARD_CASH_REFUND_LIMIT | MIN_TOPUP | REFUND_APPROVAL_LIMIT | CHILD_FARE | ELDERLY_FARE | INFANT_MAX_AGE | CHILD_MAX_AGE | ELDERLY_MIN_AGE | CHILD_QR_ENABLED | CHILD_DAILY_LIMIT | CHILD_NO_BALANCE_ACTION | EXIT_METHODS | EXIT_WAIT_SECONDS | EXIT_RADIUS_M | EXIT_MAX_ACCURACY_M | EXIT_SECOND_MEASURE_S | EXIT_COUNTDOWN_S | EXIT_LEAVE_DISTANCE_M | EXIT_POLL_INTERVAL_S | EXIT_BUS_VISIT_WINDOW_MIN | EXIT_BUS_STALE_SECONDS | VEHICLE_POS_RETENTION_DAYS | POS_GPS_INTERVAL_S | EXIT_MATCH_HOURS | EXIT_SIGNAL_TTL_S | JOURNEY_WALK_MAX_M | JOURNEY_TRANSFER_WALK_M | JOURNEY_WALK_KMH | JOURNEY_BUS_KMH | JOURNEY_WAIT_MIN | JOURNEY_TRANSFER_PENALTY_MIN | PICKUP_TTL_MIN | PICKUP_SHOW_STOPS | PICKUP_RADIUS_M | PICKUP_MAX_PER_HOUR | STOP_MISMATCH_THRESHOLD | OFFLINE_EXIT_MAX_HOURS | STUDENT_EXPIRE_REMIND_DAYS | CHILD_EXPIRE_REMIND_DAYS | COMPANION_MAX_CHILDREN | MANUAL_HIGH_MIN_SCANS | MANUAL_HIGH_PERCENT"
        string value
        date valid_from
        date valid_to
    }
    ShiftAssignments {
        uuid id PK
        uuid user_id FK
        uuid route_id FK
        uuid company_id FK "chụp lại, để nhân viên chuyển đơn vị không lộ ca cũ"
        string vehicle_plate "ca POS"
        date work_date
        string role "CREW | CASHIER"
        string duty "DRIVER | ATTENDANT, chỉ CREW"
        bool pos_holder "đúng một người mỗi xe, mỗi khung giờ"
        timestamptz start_at
        timestamptz end_at
        string counter_location "ca quầy"
        string status "DRAFT | PUBLISHED | OPEN | DONE | NEEDS_REPLACEMENT | CANCELLED"
        string override_reason "vi phạm ràng buộc mềm"
    }
    Shifts {
        uuid id PK
        uuid user_id FK
        uuid device_id FK
        uuid route_id FK "ca POS"
        string vehicle_plate "ca POS, từ phân công"
        string role "CREW | CASHIER"
        uuid company_id FK "chụp lại lúc mở ca"
        timestamptz opened_at
        timestamptz closed_at
        int clock_offset_ms
        int opening_cash "ca quầy"
        int cash_collected "hệ thống tính"
        int cash_received "người nhận bàn giao nhập"
        uuid received_by FK "khác user_id"
        timestamptz received_at "lúc nhận tiền bàn giao"
        string received_note "ghi chú lúc nhận tiền"
        uuid shift_assignment_id FK
        uuid received_in_shift_id FK "ca quầy nhận tiền, có thể rỗng"
        uuid resolved_by FK "xử lý lệch, khác received_by"
        timestamptz resolved_at "lúc xử lý lệch"
        int reprint_count "số vé in lại"
        string resolution "PAID_BACK | MISCOUNT | COMPANY_BEARS"
        string discrepancy_reason
        uuid force_closed_by FK "Quản lý đơn vị đóng ca cưỡng bức; rỗng = kết ca bình thường"
        string force_close_reason
        string slip_code UK "mã trên phiếu kết ca"
        string force_close_reason_code "DEVICE_BROKEN | DEVICE_LOST | OTHER"
        string status "OPEN | CLOSED | RECONCILED | DISCREPANCY"
    }
    Timetables {
        uuid id PK
        uuid route_id FK
        string direction "OUT | BACK"
        string day_type "WEEKDAY | SATURDAY | SUNDAY_HOLIDAY"
        string mode "HEADWAY | LIST"
        json headway_rules "giờ đầu, giờ cuối, phút/chuyến theo khung"
        date valid_from
        date valid_to
    }
    PlannedTrips {
        uuid id PK
        uuid timetable_id FK
        time departure_time
        time arrival_time "ước tính"
    }
    ShiftAssignmentTrips {
        uuid shift_assignment_id PK, FK
        uuid planned_trip_id PK, FK
    }
    StaffAbsences {
        uuid id PK
        uuid user_id FK
        uuid company_id FK "chụp lại"
        date from_date
        date to_date
        string kind "ANNUAL | SICK | PERSONAL"
        string reason
        bool urgent "gửi dưới 24 giờ"
        string status "PENDING | APPROVED | REJECTED | CANCELLED | EXPIRED"
        uuid reviewed_by FK
        string reject_reason
        timestamptz created_at "tính mốc 24 giờ"
        timestamptz reviewed_at
    }
    SupportTickets {
        uuid id PK
        uuid user_id FK "người gửi"
        uuid company_id FK
        uuid device_id FK "có thể rỗng"
        uuid review_flag_id FK "lượt nghi vấn dẫn tới yêu cầu kiểm tra máy, có thể rỗng"
        string kind "ACCOUNT | DEVICE | NETWORK | OTHER"
        string description
        bool during_shift "server đánh dấu"
        string status "OPEN | IN_PROGRESS | WAITING_MANAGER | RESOLVED"
        uuid handled_by FK
        string resolution
        timestamptz created_at
        timestamptz resolved_at
    }
    OpsSettings {
        string key PK "MAX_WORK_HOURS_DAY | MAX_WORK_HOURS_WEEK | MIN_REST_HOURS | MAX_DRIVING_CONTINUOUS_HOURS | LEAVE_NOTICE_HOURS | TRIP_MATCH_MINUTES"
        string value
    }
    Trips {
        uuid id PK
        uuid shift_id FK
        uuid planned_trip_id FK "có thể rỗng: ngoài lịch"
        string direction "OUT | BACK"
        timestamptz started_at
        timestamptz ended_at
        bool auto_closed "quên bấm, tự đóng sau 3 giờ"
        bool incident "xe hỏng giữa chuyến, khách chuyển sang xe khác"
    }
    ScanLogs {
        uuid id PK "UUIDv7 từ POS, hoặc từ app với APP_GPS"
        uuid device_id FK "máy ghi lượt; APP_GPS: điện thoại khách"
        bigint device_seq "rỗng với APP_GPS"
        bytes prev_hmac
        bytes event_hmac "HMAC của sự kiện sinh ra lượt"
        uuid trip_id FK "rỗng với lượt quẹt xuống"
        string tap "ON | OFF"
        string vehicle_plate "OFF ở đầu đọc: biển số của đầu đọc"
        int stop_seq "trạm POS báo"
        string stop_source "GPS | MANUAL"
        uuid matched_on_id FK "OFF: lượt lên được ghép; mỗi lượt lên tối đa một OFF đầu đọc và một OFF qua app"
        string method "QR | NFC | CCCD | CASH | MANUAL_FREE | APP_GPS | COMPANION | CHILD_QR"
        uuid user_id FK
        uuid card_id FK
        string raw_card_uid "chỉ khi mã thẻ chưa đăng ký"
        uuid child_pass_id FK "chỉ CHILD_QR"
        uuid companion_of_id FK "COMPANION: lượt của phụ huynh"
        string cccd_hash "chỉ CCCD"
        string manual_reason "chỉ MANUAL_FREE: UNDER_AGE | ELDERLY_VNEID | CCCD_UNREADABLE | VEHICLE_TRANSFER (không tính sản lượng) | OTHER"
        string receipt_no "vé lẻ"
        string qr_nonce "QR: phát hiện một mã dùng trên hai xe"
        timestamptz qr_issued_at
        timestamptz scanned_at "đã chỉnh lệch giờ"
        float lat
        float lng
        float confirm_lat "APP_GPS: lần đo 2"
        float confirm_lng
        string gps_check "APP_GPS: THREE_WAY | PHONE_ONLY"
        int bus_distance_m "APP_GPS: khoảng cách tới xe; rỗng với PHONE_ONLY"
        string exit_methods "ON: cách xuống được bật lúc lên"
        string mode "ONLINE | OFFLINE | PENDING"
        string pos_result "GREEN | RED | YELLOW"
        int fare_charged "server, đủ 6 bước"
        string fare_rule_applied
        string concession "ON: ưu đãi đã áp lúc lên, NONE | ELDERLY | STUDENT; rỗng = dòng cũ, coi là NONE"
        int cap_fare "giá xét trần: bước 1 sau ưu đãi đối tượng; rỗng = không tính trần hoặc dòng cũ (dùng fare_charged)"
        string loss_reason "UNKNOWN_CARD | DELETED_ACCOUNT | CARD_LOCKED | CHILD_OVER_LIMIT | DEVICE_REVOKED | CHILD_CODE_INVALID | CHILD_CODE_EXPIRED | COMPANION_OVER_LIMIT | PARENT_SCAN_NOT_FOUND; rỗng = không thất thu"
        timestamptz synced_at
    }
    PosEvents {
        uuid event_id PK "UUIDv7 từ POS"
        uuid device_id FK
        uuid shift_id FK "rỗng khi bị từ chối vì ca lạ"
        uuid trip_id "chuyến máy gửi; không có khóa ngoại"
        bigint seq "số thứ tự sự kiện của máy"
        string kind "SCAN | TRIP_START | TRIP_END"
        string payload "đúng chuỗi đã ký"
        bytes prev_hmac
        bytes hmac
        json result_json "kết quả đã trả cho POS"
        string status "ACCEPTED | REJECTED"
        string reject_code
        timestamptz occurred_at "đã chỉnh lệch giờ"
        timestamptz received_at
    }
    Blacklist {
        uuid id PK
        string target_type "CARD | USER | DEVICE | CHILD_PASS"
        uuid target_id
        int child_qr_version "chỉ CHILD_PASS: chặn từ phiên bản này trở về trước"
        string reason "LOST | DEBT | SUSPECTED_CLONE | RETURNED | REPLACED | LOCKED_BY_OWNER"
        bigint version "đồng bộ xuống POS"
        timestamptz created_at
        timestamptz removed_at
    }
    CardApplications {
        uuid id PK
        uuid user_id FK
        string kind "STUDENT"
        string school
        string school_year
        string document_url
        string cccd_document_url "ảnh CCCD kèm hồ sơ"
        uuid received_by FK "quầy, có thể rỗng"
        uuid reviewed_by FK "khác người tiếp nhận"
        string status "SUBMITTED | APPROVED | REJECTED"
        string reject_reason
        timestamptz created_at
        timestamptz reviewed_at
    }
    Complaints {
        uuid id PK
        int number UK "số hiện cho người dùng"
        uuid user_id FK
        string channel "APP | COUNTER"
        string reason
        string description
        string status "OPEN | WAITING_ADMIN | ACCEPTED | REJECTED"
        string reply
        timestamptz due_at
        int refund_amount
        uuid handled_by FK
        timestamptz created_at
        timestamptz closed_at
    }
    OpsReferrals {
        uuid id PK
        uuid complaint_id FK
        uuid route_id FK
        string kind "FARE | STOP | SCHEDULE"
        string note
        string status "OPEN | ANSWERED"
        uuid created_by FK
        timestamptz created_at
        string answer
        uuid answered_by FK
        timestamptz answered_at
    }
    AuditLogs {
        uuid id PK
        uuid actor_id FK
        string action
        string entity
        uuid entity_id
        json before
        json after
        string reason "bắt buộc với tra cứu khách, khóa, điều chỉnh"
        string reference "mã khiếu nại, yêu cầu hỗ trợ..."
        timestamptz at
    }
    PendingExitRequests {
        uuid exit_id PK "UUIDv7 từ app hành khách"
        uuid user_id FK
        uuid device_id FK
        uuid scan_on_id "lượt lên chưa đồng bộ, có thể rỗng"
        float lat1
        float lng1
        float accuracy1_m
        timestamptz measured_at1
        float lat2
        float lng2
        float accuracy2_m
        timestamptz measured_at2
        bool is_mocked
        json offline_samples
        string signature "chữ ký ECDSA P-256 của thiết bị khách"
        string status "PENDING | MATCHED | REJECTED | EXPIRED"
        json result_json
        uuid matched_scan_on_id FK
        timestamptz expires_at
        timestamptz created_at
        timestamptz processed_at
    }
    ScanFareStates {
        uuid scan_log_id PK, FK "lượt lên"
        string fare_rule "bước quyết định giá sau khi tính lại"
        int cap_fare "giá xét trần sau khi tính lại; rỗng = không tính trần"
        timestamptz updated_at
    }
    ExpiryReminders {
        uuid user_id PK, FK
        string kind PK "STUDENT_EXPIRE | CHILD_EXPIRE"
        uuid target_id PK
        date expiry_date PK
        timestamptz sent_at
    }
```

## Khác với danh sách bảng ở đặc tả
- Thêm `Devices` (chứng chỉ thiết bị cho điện thoại khách, POS, máy quầy), `UserRoles`, `ShiftAssignments` (phân ca), `AuditLogs`, bảng nối `PassRoutes`, `PosEvents` (sự kiện POS gửi lên, chỉ thêm).
- Khóa chính ghép (nhiều cột ghi `PK` trong một bảng) dùng cho bảng nối; `OpsSettings` lấy `key` làm khóa.
- Không có `Tickets`: [mo-hinh-cot-loi](../../05-database/mo-hinh-cot-loi.md).
- `ScanLogs` không có khóa ngoại tới `Shifts` trực tiếp, đi qua `Trips`.
- Số đã thu của một lượt lấy từ `WalletTransactions`, không từ `ScanLogs.fare_charged` (giá lúc ghi). View `v_ride_fares` ghép sổ cái với `ScanFareStates` (không có dòng thì dùng `ScanLogs`); trần, chuyển tuyến, xuống xe, lịch sử khách và báo cáo đọc qua view này.
- Hàm `tb_reachable_fare(nhóm giá, tuyến, chiều, ngày)`: bậc cao nhất đi được theo số trạm của chiều, dùng cho giá niêm yết, vé lẻ và giá thu khi lên.
