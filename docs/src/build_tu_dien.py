"""Sinh docs/05-database/tu-dien-du-lieu.md từ ERD.

Kiểu, khóa và ghi chú lấy từ docs/diagrams/erd/erd.md; ý nghĩa cột không có ghi chú và cột được để trống khai báo ở dưới.
Cột không có mô tả hoặc khai báo thừa thì script báo lỗi, để từ điển không lệch ERD.
"""
import pathlib
import re
import sys

DOCS = pathlib.Path(__file__).resolve().parents[1]
ERD = DOCS / "diagrams/erd/erd.md"
OUT = DOCS / "05-database/tu-dien-du-lieu.md"

TYPES = {"uuid": "uuid", "string": "text", "int": "integer", "smallint": "smallint", "bigint": "bigint", "inet": "inet", "bytes": "bytea", "json": "jsonb",
         "bool": "boolean", "float": "double precision", "date": "date", "time": "time", "timestamptz": "timestamptz"}

GROUPS = [
    ("Đơn vị, người, thiết bị (`identity`)", {
        "TransportCompanies": "Đơn vị vận tải", "Users": "Mọi người dùng: khách, nhân viên, quản lý", "UserRoles": "Vai trò của từng người",
        "Devices": "Điện thoại khách, POS, đầu đọc cửa ra, máy quầy, điện thoại nhân viên", "DeviceChallenges": "Nonce chứng minh khóa thiết bị, dùng một lần", "Sessions": "Phiên đăng nhập", "TrustedBrowsers": "Trình duyệt đã nhớ của Web Admin để bỏ qua OTP trong 30 ngày; chỉ thêm và thu hồi", "LoginAttempts": "Lần đăng nhập sai của tài khoản có thật; chỉ thêm", "RecordAttachments": "Ảnh đính kèm yêu cầu hỗ trợ, khiếu nại, đơn xin nghỉ; chỉ thêm",
        "OtpChallenges": "Mã OTP đã gửi", "Notifications": "Thông báo trong app", "SupportTickets": "Yêu cầu hỗ trợ kỹ thuật"}),
    ("Tuyến, trạm, độ đông (`route_crowding`)", {
        "Routes": "Tuyến xe buýt", "RouteVersions": "Nhóm giá, cách tính, cách xác nhận xuống của tuyến theo từng thời kỳ", "Stops": "Trạm", "RouteStops": "Thứ tự trạm trên từng chiều của tuyến",
        "CompanyContracts": "Hợp đồng giữa Trung tâm và đơn vị vận tải", "ContractRoutes": "Tuyến được giao theo hợp đồng",
        "TripOccupancy": "Số lượt lên, xuống của chuyến, để ước tính độ đông", "TripRatings": "Khách đánh giá sau chuyến",
        "Places": "Địa điểm để khách tìm, từ Overture Maps", "RouteShapes": "Đường chạy của tuyến theo từng chiều, để vẽ và tính quãng đường"}),
    ("Ví, giá, vé, thẻ (`fare_wallet`)", {
        "Wallets": "Ví, mỗi người một ví", "WalletTransactions": "Sổ cái, chỉ thêm; số dư là tổng các dòng", "PaymentOrders": "Lệnh nạp qua cổng thanh toán giả lập", "PayeeAccounts": "Tài khoản nhận tiền nạp ví, chỉ thêm",
        "PhysicalCards": "Thẻ NFC, chỉ là mã định danh", "Passes": "Vé ngày, tuần, tháng", "PassRoutes": "Tuyến mà vé kỳ được đi",
        "ChildPasses": "Mã QR in cho trẻ em", "CardApplications": "Hồ sơ ưu đãi học sinh, sinh viên", "FareGroups": "Nhóm giá", "FareGroupPrices": "Giá gốc của nhóm theo từng thời kỳ", "PassPrices": "Giá bán vé ngày, tuần, tháng theo từng thời kỳ",
        "FareStopBands": "Bậc giá theo số trạm", "TimeBands": "Khung giờ thấp điểm", "FarePolicies": "Tham số chính sách giá", "Blacklist": "Thẻ, tài khoản, máy, mã trẻ em bị chặn"}),
    ("Xe, lịch, phân ca (`scheduling`)", {
        "Vehicles": "Xe của đơn vị", "Timetables": "Lịch chạy theo tuyến, chiều, loại ngày", "PlannedTrips": "Chuyến dự kiến",
        "ShiftAssignments": "Ca được phân", "ShiftAssignmentTrips": "Chuyến dự kiến của ca", "StaffAbsences": "Đơn xin nghỉ", "PayRates": "Đơn giá lương", "PayBonusRules": "Mốc thưởng theo chuyến hoặc ngày công", "PayAdjustments": "Khoản cộng hoặc điều chỉnh riêng theo tháng", "OpsSettings": "Ngưỡng vận hành"}),
    ("Ca, lượt đi, khiếu nại (`pos_ops`)", {
        "Shifts": "Ca thực tế trên POS hoặc quầy", "Trips": "Chuyến đã chạy", "VehiclePositions": "Vị trí xe, giữ 35 ngày", "ExitSignals": "Khách bấm xuống xe, để POS kêu báo; không dùng tính tiền", "PickupRequests": "Khách ở trạm báo xe đón; không lưu tọa độ", "PickupRequestLines": "Tuyến được báo của một yêu cầu", "PickupRequestBuses": "Xe chưa qua trạm và còn cách mấy trạm", "ScanLogs": "Từng lượt lên, xuống xe; chỉ thêm",
        "PosEvents": "Sự kiện POS gửi lên, kể cả bị từ chối; chỉ thêm", "PendingExitRequests": "Yêu cầu xuống xe chờ lượt lên đồng bộ", "ScanFareStates": "Cách tính hiện hành của lượt sau khi tính lại", "ReviewFlags": "Dấu hiệu nghi vấn cần xem", "Incidents": "Báo động SOS từ POS", "ServiceFeedback": "Phản ánh dịch vụ của khách", "BankDeposits": "Lần nộp tiền ca vào ngân hàng; chỉ thêm", "BankDepositShifts": "Ca nằm trong một lần nộp", "BankDepositVoids": "Phiếu nộp đã hủy; chỉ thêm", "SupportTicketMessages": "Trao đổi trong yêu cầu hỗ trợ; chỉ thêm", "Complaints": "Khiếu nại trừ tiền sai", "ComplaintScans": "Lượt bị khiếu nại", "OpsReferrals": "Việc Vé và khách hàng chuyển Khai thác xác minh từ khiếu nại"}),
    ("Dùng chung (`core`)", {"ChangeRequests": "Thay đổi chờ Admin duyệt", "AuditLogs": "Nhật ký thao tác, chỉ thêm", "ExpiryReminders": "Chống gửi trùng nhắc hết hạn"}),
]

# Ý nghĩa chung theo tên cột
COMMON = {
    "id": "Khóa chính", "created_at": "Lúc tạo", "reviewed_at": "Lúc duyệt hoặc từ chối", "reviewed_by": "Người duyệt", "handled_by": "Người xử lý",
    "resolved_at": "Lúc xử lý xong", "closed_at": "Lúc đóng", "valid_from": "Ngày bắt đầu hiệu lực", "valid_to": "Ngày hết hiệu lực; rỗng = chưa có hạn",
    "status": "Trạng thái", "reason": "Lý do", "reject_reason": "Lý do từ chối", "description": "Mô tả của người gửi", "name": "Tên", "kind": "Loại",
    "user_id": "Người dùng", "company_id": "Đơn vị vận tải", "route_id": "Tuyến", "stop_id": "Trạm", "device_id": "Máy", "wallet_id": "Ví", "trip_id": "Chuyến",
    "shift_id": "Ca", "pass_id": "Vé kỳ", "contract_id": "Hợp đồng", "complaint_id": "Khiếu nại", "scan_log_id": "Lượt đi", "timetable_id": "Lịch chạy",
    "fare_group_id": "Nhóm giá", "shift_assignment_id": "Ca được phân", "planned_trip_id": "Chuyến dự kiến", "card_id": "Thẻ NFC", "created_by": "Người tạo hoặc soạn",
    "expires_at": "Lúc hết hạn", "revoked_at": "Lúc thu hồi; rỗng = còn dùng", "revoked_by": "Người thu hồi", "vehicle_plate": "Biển số xe, chụp lại lúc ghi",
    "lat": "Vĩ độ", "lng": "Kinh độ", "accuracy_m": "Sai số GPS, mét", "started_at": "Lúc bắt đầu", "ended_at": "Lúc kết thúc", "document_url": "Đường dẫn tệp, chỉ tải qua API có kiểm quyền",
    "before": "Giá trị cũ", "after": "Giá trị mới", "value": "Giá trị, đọc theo `key`", "resolution": "Cách xử lý", "idempotency_key": "Mã chống ghi trùng khi gửi lại",
}

# Ý nghĩa riêng: Bảng.cột
OWN = {
    "Places.source": "Nguồn dữ liệu", "Places.address": "Địa chỉ", "Places.category": "Loại địa điểm theo nguồn",
    "PosEvents.event_id": "Khóa chính, chống ghi trùng khi gửi lại", "PosEvents.trip_id": "Chuyến", "PosEvents.seq": "Thứ tự trong chuỗi của máy", "PosEvents.kind": "Loại sự kiện", "PosEvents.payload": "Nội dung JSON máy đã ký",
    "PosEvents.prev_hmac": "HMAC của sự kiện trước", "PosEvents.hmac": "HMAC của sự kiện này", "PosEvents.result_json": "Trả lại khi máy gửi lại", "PosEvents.reject_code": "Mã từ chối", "PosEvents.occurred_at": "Giờ xảy ra", "PosEvents.received_at": "Lúc server nhận",
    "Shifts.slip_code": "Mã phiếu", "Shifts.force_close_reason_code": "Nhóm lý do đóng cưỡng bức", "ScanLogs.event_hmac": "Để đối chiếu chuỗi băm",
    "OtpChallenges.phone": "Số nhận mã", "OtpChallenges.code_hash": "Mã OTP dạng băm", "OtpChallenges.attempts": "Số lần nhập sai", "OtpChallenges.used_at": "Lúc dùng; mỗi mã một lần",
    "Sessions.ip_address": "Địa chỉ IP lúc đăng nhập", "LoginAttempts.client": "App đăng nhập", "LoginAttempts.reason": "Lý do không vào được", "LoginAttempts.ip_address": "Địa chỉ IP", "LoginAttempts.device_label": "Tên máy hoặc trình duyệt",
    "RecordAttachments.entity_type": "Loại bản ghi", "RecordAttachments.entity_id": "Bản ghi chứa ảnh", "RecordAttachments.storage_key": "Khóa tệp", "RecordAttachments.content_type": "Định dạng ảnh", "RecordAttachments.byte_size": "Dung lượng, byte", "RecordAttachments.uploaded_by": "Người gửi ảnh",
    "Devices.suspended_at": "Lúc tạm khóa", "Devices.blacklist_version": "Phiên bản danh sách chặn", "Devices.clock_offset_ms": "Độ lệch đồng hồ, mili giây",
    "Sessions.refresh_hash": "Refresh token dạng băm", "Sessions.last_seen_at": "Lần dùng gần nhất",
    "TrustedBrowsers.token_hash": "Token nhớ trình duyệt dạng băm", "TrustedBrowsers.device_label": "Tên trình duyệt hoặc hệ điều hành", "TrustedBrowsers.ip_address": "Địa chỉ IP gần nhất", "TrustedBrowsers.last_used_at": "Lần đăng nhập gần nhất bằng ghi nhớ", "TrustedBrowsers.revoked_reason": "Lý do thu hồi ghi nhớ",
    "Notifications.kind": "Loại thông báo", "Notifications.title": "Tiêu đề", "Notifications.body": "Nội dung", "Notifications.read_at": "Lúc đọc",
    "PayeeAccounts.account_number": "Số tài khoản", "PayeeAccounts.account_name": "Tên chủ tài khoản",
    "PaymentOrders.amount": "Số tiền nạp, đồng", "PaymentOrders.gateway_tx_id": "Mã đối chiếu với cổng", "PaymentOrders.failure_reason": "Lý do thất bại", "PaymentOrders.settled_at": "Lúc cổng trả kết quả",
    "SupportTicketMessages.ticket_id": "Yêu cầu hỗ trợ", "SupportTicketMessages.author_id": "Người viết", "SupportTicketMessages.body": "Nội dung", "Devices.status_reported_at": "Lúc máy báo tình trạng gần nhất", "Devices.app_version": "Phiên bản app", "Devices.battery_pct": "Phần trăm pin", "Devices.pending_count": "Số lượt chưa đồng bộ",
    "BankDepositShifts.released": "Phiếu đã hủy, ca được trả lại", "BankDepositVoids.voided_by": "Quản lý đã hủy", "BankDepositVoids.reason": "Lý do hủy", "BankDepositVoids.deposit_id": "Phiếu bị hủy",
    "BankDeposits.recorded_by": "Quản lý đơn vị đã ghi", "BankDeposits.deposited_on": "Ngày nộp ở ngân hàng", "BankDeposits.amount": "Số đã nộp", "BankDepositShifts.amount": "Tiền thực nhận của ca", "BankDepositShifts.deposit_id": "Lần nộp",
    "ServiceFeedback.number": "Số hiển thị cho khách", "ServiceFeedback.occurred_at": "Lúc xảy ra sự việc", "ServiceFeedback.reply": "Câu trả lời, ghi một lần", "ServiceFeedback.replied_by": "Quản lý đơn vị đã trả lời", "ServiceFeedback.replied_at": "Lúc trả lời",
    "Incidents.received_at": "Lúc server nhận", "Incidents.acked_by": "Quản lý đã nhận", "Incidents.acked_at": "Lúc nhận", "Incidents.resolved_by": "Quản lý đã đóng",
    "Incidents.resolved_at": "Lúc đóng", "Incidents.shift_id": "Ca đang mở lúc bấm", "Incidents.company_id": "Đơn vị của xe", "Incidents.device_id": "Máy POS đã bấm", "Incidents.route_id": "Tuyến đang chạy",
    "Incidents.vehicle_plate": "Biển số xe", "Incidents.lat": "Vĩ độ biết gần nhất", "Incidents.lng": "Kinh độ biết gần nhất", "Incidents.false_alarm": "Người bấm báo bấm nhầm",
    "ReviewFlags.target_id": "Mã đối tượng, theo `target_type`; không có khóa ngoại", "ReviewFlags.evidence": "Số liệu làm căn cứ", "ReviewFlags.conclusion": "Kết luận của người xem",
    "ReviewFlags.company_seen_by": "Quản lý đơn vị xác nhận đã xem", "ReviewFlags.company_seen_at": "Lúc Quản lý đơn vị bấm Đã xem",
    "SupportTickets.review_flag_id": "Lượt nghi vấn máy dẫn tới yêu cầu kiểm tra",
    "OpsReferrals.note": "Ghi chú không chứa dữ liệu cá nhân gửi Khai thác", "OpsReferrals.answer": "Câu trả lời của Khai thác, ghi một lần", "OpsReferrals.answered_by": "Quản lý Khai thác đã trả lời", "OpsReferrals.answered_at": "Lúc Khai thác trả lời",
    "TripOccupancy.updated_at": "Lần cập nhật gần nhất", "ChildPasses.guardian_user_id": "Phụ huynh, chủ ví bị trừ", "ChildPasses.display_name": "Tên gọi của con; không in lên QR", "ChildPasses.birth_date": "Ngày sinh, để tính hạn",
    "TransportCompanies.name": "Tên đơn vị", "TransportCompanies.address": "Địa chỉ", "TransportCompanies.legal_representative": "Người đại diện pháp luật", "TransportCompanies.license_issued_at": "Ngày cấp giấy phép",
    "TransportCompanies.license_issuer": "Nơi cấp giấy phép", "TransportCompanies.license_document_url": "Bản chụp giấy phép, chỉ tải qua API có kiểm quyền", "TransportCompanies.status_reason": "Lý do tạm ngừng hoặc chấm dứt",
    "CompanyContracts.contract_no": "Số hợp đồng", "CompanyContracts.starts_on": "Ngày bắt đầu", "CompanyContracts.ends_on": "Ngày kết thúc", "Vehicles.seats": "Số chỗ", "Vehicles.badge_expires_on": "Ngày hết hạn phù hiệu",
    "PayRates.rate": "Đơn giá, đồng", "PayAdjustments.review_note": "Ghi chú khi duyệt hoặc từ chối", "PayAdjustments.voided_by": "Quản lý hủy khoản đã duyệt", "PayAdjustments.voided_at": "Lúc hủy", "PayAdjustments.void_reason": "Lý do hủy", "Users.pending_phone_by": "Người nhập số mới", "Users.full_name": "Họ tên; rỗng khi quầy chỉ tạo bằng số điện thoại", "Users.birth_year": "Năm sinh, để tính ưu đãi", "Users.ekyc_verified": "Đã xác thực danh tính (giả lập)",
    "Users.ekyc_status": "Trạng thái hồ sơ định danh", "Users.ekyc_revoked_reason": "Lý do thu hồi", "Users.ekyc_reviewed_by": "Người duyệt hoặc thu hồi",
    "Users.ekyc_reviewed_at": "Lúc duyệt hoặc thu hồi", "Users.ekyc_submitted_at": "Lúc khách nộp gần nhất", "Users.birth_date": "Ngày sinh theo CCCD", "Users.hometown": "Quê quán theo CCCD",
    "Users.cccd_front_image_url": "Ảnh mặt trước CCCD", "Users.cccd_back_image_url": "Ảnh mặt sau CCCD", "Users.cccd_selfie_image_url": "Ảnh khuôn mặt",
    "CardApplications.cccd_document_url": "Ảnh CCCD kèm hồ sơ",
    "Devices.approved_at": "Lúc duyệt", "Devices.enrolled_at": "Lúc máy gửi khóa công khai", "Devices.last_used_at": "Lần dùng gần nhất", "Devices.cert_expires_at": "Hạn chứng chỉ; rỗng khi chưa duyệt",
    "DeviceChallenges.used_at": "Lúc dùng; mỗi nonce một lần",
    "PhysicalCards.managed_by_user_id": "Người thân quản lý hộ", "PhysicalCards.expiry_date": "Hạn thẻ", "PhysicalCards.deposit_amount": "Tiền cọc đã thu, đồng", "PhysicalCards.locked_at": "Lúc khóa; lượt sau lúc này không tính cho khách",
    "Passes.price": "Giá lúc mua, đồng", "Passes.purchased_at": "Lúc mua", "Passes.activated_at": "Lúc lượt đầu tiên; rỗng = chưa dùng", "Passes.cancelled_at": "Lúc khách hủy, đã hoàn 100% vào ví", "Passes.valid_until": "Hạn dùng, tính từ lúc kích hoạt",
    "Routes.ref": "Số hiệu tuyến", "Stops.osm_id": "Mã trên OpenStreetMap", "FareGroupPrices.base_fare": "Giá gốc vé lượt, đồng", "PassPrices.price": "Giá bán, đồng",
    "FareStopBands.from_stops": "Từ số trạm", "FareStopBands.fare": "Giá của bậc, đồng", "TimeBands.start_time": "Giờ bắt đầu", "TimeBands.end_time": "Giờ kết thúc",
    "ShiftAssignments.work_date": "Ngày làm", "ShiftAssignments.start_at": "Giờ bắt đầu dự kiến", "ShiftAssignments.end_at": "Giờ kết thúc dự kiến",
    "Shifts.opened_at": "Lúc mở ca", "Shifts.closed_at": "Lúc kết ca", "Shifts.clock_offset_ms": "Độ lệch giờ máy so với server lúc mở ca, mili giây", "Shifts.force_close_reason": "Lý do đóng cưỡng bức, bắt buộc khi có người đóng", "Shifts.discrepancy_reason": "Lý do lệch tiền",
    "PlannedTrips.departure_time": "Giờ xuất bến", "StaffAbsences.from_date": "Nghỉ từ ngày", "StaffAbsences.to_date": "Nghỉ tới ngày",
    "ScanLogs.prev_hmac": "HMAC của sự kiện trước; rỗng với APP_GPS", "ScanLogs.user_id": "Tài khoản bị trừ tiền; rỗng với vé lẻ, CCCD, lượt thủ công",
    "ScanLogs.confirm_lng": "APP_GPS: kinh độ lần đo 2", "ScanLogs.fare_rule_applied": "Bước quyết định giá, vd `PASS`, `TRANSFER`", "ScanLogs.synced_at": "Lúc server nhận", "ScanLogs.qr_issued_at": "Giờ ghi trong mã QR",
    "Blacklist.target_id": "Mã đối tượng, theo `target_type`; không có khóa ngoại", "Blacklist.removed_at": "Lúc gỡ; rỗng = đang chặn",
    "CardApplications.school": "Tên trường", "CardApplications.school_year": "Năm học", "Complaints.reason": "Lý do khách chọn", "Complaints.reply": "Trả lời cho khách",
    "Complaints.due_at": "Hạn xử lý", "Complaints.refund_amount": "Tiền hoàn, đồng", "AuditLogs.actor_id": "Người thao tác; rỗng = hệ thống", "AuditLogs.action": "Việc đã làm", "AuditLogs.entity": "Loại đối tượng", "AuditLogs.entity_id": "Mã đối tượng", "AuditLogs.at": "Lúc thao tác",
    "PendingExitRequests.lat1": "Vĩ độ lần đo 1", "PendingExitRequests.lng1": "Kinh độ lần đo 1", "PendingExitRequests.accuracy1_m": "Sai số GPS lần đo 1, mét", "PendingExitRequests.measured_at1": "Giờ đo lần 1",
    "PendingExitRequests.lat2": "Vĩ độ lần đo 2", "PendingExitRequests.lng2": "Kinh độ lần đo 2", "PendingExitRequests.accuracy2_m": "Sai số GPS lần đo 2, mét", "PendingExitRequests.measured_at2": "Giờ đo lần 2",
    "PendingExitRequests.is_mocked": "Cờ vị trí giả lập từ thiết bị", "PendingExitRequests.offline_samples": "Các lần đo bổ sung khi chờ xe rời trạm", "PendingExitRequests.result_json": "Kết quả xử lý cuối cùng",
    "PickupRequestLines.request_id": "Yêu cầu báo xe", "PickupRequestLines.stop_name": "Tên trạm lên lúc báo", "PickupRequestBuses.request_id": "Yêu cầu báo xe",
    "PendingExitRequests.matched_scan_on_id": "Lượt lên đã ghép", "PendingExitRequests.processed_at": "Lúc xử lý xong",
    "ExpiryReminders.target_id": "Mã đối tượng nhắc hết hạn", "ExpiryReminders.expiry_date": "Ngày hết hạn tương ứng", "ExpiryReminders.sent_at": "Lúc đã gửi nhắc",
    "ScanFareStates.updated_at": "Lúc tính lại gần nhất",
}

# Cột được để trống
NULLABLE = {
    "TransportCompanies": "status_reason", "Users": "username password_hash pending_phone pending_phone_by pending_phone_requested_at full_name company_id cccd_hash birth_year birth_date hometown cccd_front_image_url cccd_back_image_url cccd_selfie_image_url ekyc_revoked_reason ekyc_reviewed_by ekyc_reviewed_at ekyc_submitted_at concession_until concession_since created_by approved_by",
    "UserRoles": "scope", "Devices": "suspended_at blacklist_version clock_offset_ms status_reported_at app_version battery_pct pending_count name approved_by approved_at decision_note last_used_at hmac_key_enc user_id company_id vehicle_plate counter_location cert_expires_at revoked_at last_seq last_hmac revoke_version pairing_code attached_to enrolled_by_user_id enrollment_expires_at enrollment_claimed_at",
    "DeviceChallenges": "user_id used_at",
    "Sessions": "device_id device_label refresh_hash revoked_at revoked_by ip_address", "TrustedBrowsers": "device_label ip_address revoked_at revoked_reason", "LoginAttempts": "ip_address device_label", "OtpChallenges": "user_id used_at", "Notifications": "data read_at", "SupportTickets": "device_id review_flag_id handled_by resolution resolved_at",
    "Routes": "company_id exit_methods_suspended", "RouteVersions": "exit_methods valid_to name", "Stops": "osm_id", "RouteStops": "valid_to", "CompanyContracts": "document_url", "TripRatings": "stars crowd",
    "WalletTransactions": "scan_log_id shift_id complaint_id payment_order_id pass_id", "PaymentOrders": "idempotency_key gateway_tx_id failure_reason settled_at", "PhysicalCards": "managed_by_user_id expiry_date locked_at issued_at", "Passes": "activated_at valid_until fare_group_id cancelled_at",
    "CardApplications": "cccd_document_url received_by reviewed_by reject_reason reviewed_at", "FareGroupPrices": "valid_to", "PassPrices": "fare_group_id valid_to", "FareStopBands": "to_stops valid_to", "TimeBands": "valid_to", "FarePolicies": "valid_to", "Blacklist": "child_qr_version removed_at",
    "Timetables": "valid_to", "ShiftAssignments": "route_id vehicle_plate duty counter_location override_reason user_id", "StaffAbsences": "reason reviewed_by reject_reason reviewed_at", "PayRates": "valid_to", "PayBonusRules": "valid_to", "PayAdjustments": "corrects_id reviewed_by reviewed_at review_note voided_by voided_at void_reason",
    "Shifts": "route_id vehicle_plate closed_at opening_cash cash_collected cash_received received_by received_in_shift_id resolved_by resolution discrepancy_reason force_closed_by force_close_reason slip_code force_close_reason_code received_at received_note resolved_at reprint_count", "Trips": "planned_trip_id ended_at", "VehiclePositions": "trip_id accuracy_m vehicle_plate",
    "PosEvents": "shift_id trip_id prev_hmac result_json reject_code",
    "ScanLogs": "device_seq prev_hmac event_hmac trip_id vehicle_plate stop_seq stop_source matched_on_id user_id card_id raw_card_uid child_pass_id companion_of_id cccd_hash manual_reason receipt_no qr_nonce qr_issued_at lat lng confirm_lat confirm_lng gps_check bus_distance_m exit_methods pos_result fare_charged fare_rule_applied concession cap_fare loss_reason",
    "ReviewFlags": "scan_log_id conclusion reviewed_by reviewed_at company_seen_by company_seen_at", "Complaints": "description reply due_at refund_amount handled_by closed_at",
    "OpsReferrals": "answer answered_by answered_at",
    "ChangeRequests": "complaint_id company_id before decision_no effective_from reviewed_by reject_reason reviewed_at after notice reminded_at", "AuditLogs": "actor_id entity_id before after reason reference",
    "BankDeposits": "note",
    "ServiceFeedback": "vehicle_plate reply replied_by replied_at",
    "Incidents": "trip_id lat lng acked_by acked_at resolved_by resolved_at resolution_note vehicle_plate",
    "ExitSignals": "stop_seq delivered_at", "PickupRequests": "closed_at close_reason", "Places": "address address_search category confidence data_release", "RouteShapes": "valid_to",
    "PendingExitRequests": "scan_on_id signature result_json matched_scan_on_id processed_at",
    "ScanFareStates": "cap_fare",
}

# Khóa ngoại không suy được từ tên cột
FK = {"request": "PickupRequests", "change_request": "ChangeRequests", "deposit": "BankDeposits", "ticket": "SupportTickets", "author": "Users", "user": "Users", "device": "Devices", "company": "TransportCompanies", "route": "Routes", "stop": "Stops", "wallet": "Wallets", "trip": "Trips", "shift": "Shifts", "pass": "Passes",
      "contract": "CompanyContracts", "complaint": "Complaints", "scan_log": "ScanLogs", "timetable": "Timetables", "fare_group": "FareGroups", "shift_assignment": "ShiftAssignments",
      "planned_trip": "PlannedTrips", "card": "PhysicalCards", "payment_order": "PaymentOrders", "child_pass": "ChildPasses", "matched_on": "ScanLogs", "matched_scan_on": "ScanLogs", "scan_on": "ScanLogs", "companion_of": "ScanLogs",
      "received_in_shift": "Shifts", "guardian_user": "Users", "owner_user": "Users", "managed_by_user": "Users", "actor": "Users", "enrolled_by_user": "Users", "corrects": "PayAdjustments", "review_flag": "ReviewFlags"}

RULES = """## Ràng buộc nhiều cột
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
"""


def main():
    erd = ERD.read_text(encoding="utf-8")
    tables = {}
    for name, body in re.findall(r"^    ([A-Z]\w+) \{\n(.*?)^    \}", erd, re.M | re.S):
        tables[name] = [re.match(r'(\w+) (\w+)((?: ?(?:PK|FK|UK),?)*)(?: "(.*)")?$', l.strip()).groups() for l in body.strip().split("\n")]
    errors, used_own, listed = [], set(), [t for _, g in GROUPS for t in g]
    errors += [f"bảng chưa có nhóm: {t}" for t in tables if t not in listed] + [f"nhóm có bảng lạ: {t}" for t in listed if t not in tables]
    for t, cols in NULLABLE.items():
        have = {c[1] for c in tables.get(t, [])}
        errors += [f"NULLABLE lạ: {t}.{c}" for c in cols.split() if c not in have]
    total = sum(len(c) for c in tables.values())
    out = ["# Từ điển dữ liệu", "",
           "Sinh từ [ERD](../diagrams/erd/erd.md) bằng `python3 docs/src/build_tu_dien.py`; không sửa tay. Sai kiểu, khóa, ghi chú thì sửa ERD; sai ý nghĩa thì sửa trong script.", "",
           f"{len(tables)} bảng, {total} cột. PK: khóa chính (nhiều cột PK là khóa ghép). FK: khóa ngoại. UK: không trùng. Cột \"Trống\": có được để trống không.", ""]
    for title, group in GROUPS:
        out += [f"## {title}", ""]
        for t, purpose in group.items():
            if t not in tables:
                continue
            out += [f"### `{t}`", f"{purpose}.", "", "| Cột | Kiểu | Khóa | Trống | Ý nghĩa, giá trị |", "|---|---|---|---|---|"]
            nullable = set(NULLABLE.get(t, "").split())
            for typ, col, keys, note in tables[t]:
                keys = [k for k in re.split(r"[ ,]+", keys or "") if k]
                own = OWN.get(f"{t}.{col}")
                if own:
                    used_own.add(f"{t}.{col}")
                base = own or COMMON.get(col)
                if not base and not note:
                    errors.append(f"cột chưa có mô tả: {t}.{col}")
                text = ". ".join(x for x in (base, note) if x)
                if "FK" in keys:
                    ref = FK.get(col[:-3]) if col.endswith("_id") else "Users"
                    if not ref:
                        errors.append(f"không biết khóa ngoại: {t}.{col}")
                    keys[keys.index("FK")] = f"FK → `{ref}`"
                if "PK" in keys and col in nullable:
                    errors.append(f"khóa chính để trống: {t}.{col}")
                text = text.replace(" | ", ", ").replace("|", "/")
                out.append(f"| `{col}` | {TYPES[typ]} | {', '.join(keys)} | {'có' if col in nullable else 'không'} | {text} |")
            out.append("")
    errors += [f"OWN thừa: {k}" for k in OWN if k not in used_own]
    if errors:
        sys.exit("\n".join(errors))
    OUT.write_text("\n".join(out) + "\n" + RULES, encoding="utf-8")
    print(f"{OUT.name}: {len(tables)} bảng, {total} cột")


if __name__ == "__main__":
    main()
