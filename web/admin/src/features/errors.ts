const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Tài khoản hoặc mật khẩu không đúng.",
  ACCOUNT_NOT_ACTIVE: "Tài khoản đang bị khóa hoặc chờ xác nhận, chưa đăng nhập được.",
  CLIENT_ROLE_MISMATCH:
    "Nhân viên xe và thu ngân đăng nhập trên máy POS, máy quầy hoặc App Nhân viên.",
  OTP_INVALID: "Mã xác nhận không còn hiệu lực. Hãy yêu cầu mã mới.",
  OTP_USED: "Mã xác nhận đã được dùng. Hãy yêu cầu mã mới.",
  OTP_EXPIRED: "Mã xác nhận đã hết hạn. Hãy yêu cầu mã mới.",
  OTP_WRONG: "Mã xác nhận không đúng.",
  OTP_MAX_ATTEMPTS: "Nhập sai quá số lần cho phép. Hãy yêu cầu mã mới.",
  RATE_LIMITED: "Bạn thao tác quá nhanh, vui lòng thử lại sau.",
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
  NOT_FOUND: "Không tìm thấy bản ghi.",
  VALIDATION_ERROR: "Dữ liệu nhập chưa hợp lệ. Vui lòng kiểm tra lại.",
  SELF_APPROVAL_FORBIDDEN: "Bạn không thể tự xác nhận tài khoản hoặc đề nghị do chính mình tạo.",
  SELF_ACTION_FORBIDDEN: "Bạn không được xử lý việc của chính mình: tài khoản, thẻ, khiếu nại, lượt đi hoặc ca của bạn.",
  CARD_LOCKED_BY_CUSTOMER: "Khách đã báo mất hoặc tự khóa thẻ này nên không mở khóa ở đây được. Hãy chọn giữ khóa và báo khách.",
  PHONE_IN_OTHER_COMPANY:
    "Số này đang thuộc đơn vị khác. Đơn vị cũ phải cho nghỉ việc trước, rồi bạn mới thêm được.",
  PHONE_EXISTS: "Số điện thoại này đã được dùng trong hệ thống.",
  PHONE_INVALID: "Số điện thoại phải gồm 10 chữ số, bắt đầu bằng số 0.",
  PHONE_CHANGE_EXISTS: "Nhân viên này đang có đề nghị đổi số chờ xác nhận.",
  PHONE_CHANGE_STALE: "Đề nghị đổi số cũ không do Admin lập. Hãy từ chối rồi đổi số lại.",
  PHONE_SAME_AS_OLD: "Số điện thoại mới phải khác số điện thoại hiện tại.",
  ENROLLMENT_EXPIRED: "Yêu cầu duyệt máy đã hết hiệu lực. Máy cần đăng nhập lại.",
  ROLE_IN_OPEN_SHIFT: "Nhân viên đang mở ca với vai trò này. Kết ca trước rồi mới bỏ vai trò.",
  USER_CONFLICT: "Tài khoản này đã có trong hệ thống.",
  USER_NOT_PENDING: "Tài khoản không còn chờ xác nhận. Hãy tải lại danh sách.",
  USER_NOT_ACTIVE: "Tài khoản không đang hoạt động.",
  USER_NOT_LOCKED: "Tài khoản không bị khóa.",
  OFFBOARD_BLOCKED: "Chưa đủ điều kiện cho nghỉ việc. Vui lòng kiểm tra các mục còn vướng.",
  MIN_ACTIVE_ADMINS: "Hệ thống phải còn ít nhất 1 Admin đang hoạt động.",
  ADMIN_ROLE_LIMIT: "Admin chỉ quản lý tài khoản cấp quản lý.",
  IT_ROLE_LIMIT: "IT đơn vị chỉ quản lý nhân viên xe và thu ngân.",
  ROLES_REQUIRED: "Phải chọn ít nhất một vai trò.",
  INVALID_ROLE_COMBINATION: "Chỉ được kiêm Nhân viên xe và Thu ngân.",
  INVALID_ROLE_SCOPE: "Vai trò và phạm vi không khớp nhau.",
  INVALID_MANAGER_SCOPE: "Vai trò và phạm vi không khớp nhau.",
  COMPANY_REQUIRED: "Phải chọn đơn vị vận tải.",
  COMPANY_NOT_ALLOWED: "Vai trò này không thuộc đơn vị nào.",
  NO_PENDING_PHONE: "Không còn đề nghị đổi số nào chờ xác nhận.",
  REASON_REQUIRED: "Vui lòng nhập lý do thực hiện.",
  NO_RESOLVER_LEFT:
    "Đơn vị chỉ có 2 Quản lý. Thu ngân hoặc người đã đóng ca phải nhận tiền, để bạn xử lý lệch.",
  SELF_RESOLVE_FORBIDDEN:
    "Người nộp, người nhận tiền và người đóng ca cưỡng bức không được tự xử lý lệch.",
  PHONE_CHANGE_PENDING: "Quản lý đơn vị phải xác nhận hoặc từ chối đổi số trước.",
  DEVICE_NOT_PENDING: "Máy không còn chờ duyệt. Hãy tải lại danh sách.",
  DEVICE_ALREADY_REVOKED: "Máy đã được thu hồi trước đó.",
  DEVICE_SUSPENDED: "Máy đang bị tạm khóa, liên hệ IT đơn vị.",
  DEVICE_NOT_ACTIVE: "Chỉ thực hiện được khi máy đang ở trạng thái hoạt động.",
  DEVICE_NOT_SUSPENDED: "Chỉ mở khóa được khi máy đang bị tạm khóa.",
  VEHICLE_HAS_EXIT_READER: "Xe này đã có một đầu đọc cửa ra đang hoạt động.",
  VEHICLE_INACTIVE: "Xe đang ngừng hoạt động, không thể gắn đầu đọc.",
  INVALID_DEVICE_KIND: "Chỉ gắn biển số xe cho thiết bị loại đầu đọc cửa ra.",
  SHIFT_CONFLICT: "Trùng giờ với ca đã phân cho người này.",
  ASSIGNMENT_NOT_CANCELLABLE: "Ca đã mở hoặc đã xong, không hủy được.",
  VEHICLE_BADGE_EXPIRED: "Xe đã hết hạn phù hiệu XE BUÝT, không thể phân ca.",
  EKYC_CHANGED: "Khách vừa gửi lại hồ sơ. Hãy xem ảnh mới rồi duyệt.",
  VEHICLE_BUSY: "Xe đã được phân cho ca khác trùng khung giờ.",
  CONTRACT_NO_EXISTS: "Số hợp đồng này đã có.",
  VEHICLE_NOT_ACTIVE: "Xe đang ngừng hoạt động hoặc bảo dưỡng, không thể phân ca.",
  MAX_WORK_HOURS_DAY: "Nhân viên vượt ngưỡng giờ làm tối đa trong ngày theo quy định.",
  MAX_WORK_HOURS_WEEK: "Nhân viên vượt ngưỡng giờ làm tối đa trong tuần (thứ Hai–Chủ nhật).",
  MAX_HOURS_EXCEEDED: "Nhân viên vượt ngưỡng giờ làm tối đa trong ngày theo quy định.",
  MIN_REST_HOURS: "Nhân viên chưa đủ thời gian nghỉ tối thiểu giữa hai ca.",
  MAX_DRIVING_CONTINUOUS_HOURS: "Tài xế vượt ngưỡng giờ lái xe liên tục tối đa.",
  MAX_CONSECUTIVE_DAYS: "Nhân viên vượt số ngày làm việc liên tiếp tối đa.",
  USER_HAS_DEBT: "Tài khoản vẫn còn nợ chưa thanh toán, không thể mở khóa thủ công.",
  NETWORK_ERROR: "Mất kết nối tới máy chủ. Vui lòng kiểm tra mạng rồi thử lại.",
  TIMEOUT_ERROR: "Máy chủ phản hồi quá lâu. Vui lòng thử lại.",
  EKYC_NOT_PENDING: "Hồ sơ không còn chờ duyệt. Hãy tải lại danh sách.",
  EKYC_ALREADY_REVOKED: "Hồ sơ đã được thu hồi trước đó.",
  ASSIGNMENT_NOT_CHANGEABLE: "Chỉ đổi được xe của ca chưa mở. Ca đang chạy phải kết ca rồi tạo ca mới.",
  ASSIGNMENT_IN_PAST: "Không thể tạo ca có giờ kết thúc đã qua.",
  SOFT_CONSTRAINT_WARNING:
    "Ca làm vi phạm ngưỡng làm việc hoặc nghỉ giữa ca. Nhập lý do ghi đè để vẫn lưu.",
  STAFF_ON_LEAVE: "Nhân viên đang có đơn nghỉ đã duyệt trong ngày này.",
  SHIFT_OVERLAP: "Nhân viên đã có ca làm trùng khung giờ này.",
  CONTRACT_ROUTE_FORBIDDEN: "Đơn vị không có hợp đồng khai thác tuyến này vào ngày đã chọn.",
  NO_VEHICLES_AVAILABLE: "Đơn vị chưa có xe hoạt động còn hạn phù hiệu để sinh ca.",
  ABSENCE_EXPIRED: "Đơn xin nghỉ đã hết hạn do đã tới giờ bắt đầu ca.",
  PAY_RATE_BACKDATED:
    "Đơn giá mới chỉ có hiệu lực từ hôm nay trở đi; chỉ lần đặt đầu tiên được lùi ngày.",
  BONUS_RULE_BACKDATED:
    "Mốc thưởng không được lùi về tháng đã qua; chỉ lần đặt đầu tiên của chức danh và loại mốc mới được lùi.",
  ADJUSTMENT_MONTH_OUT_OF_RANGE: "Chỉ được tạo khoản riêng cho tháng hiện tại hoặc tháng trước.",
  CORRECTION_TARGET_INVALID: "Chỉ được trừ lại từ một khoản cộng đã duyệt của cùng nhân viên.",
  CORRECTION_EXCEEDS_ORIGINAL: "Tổng số tiền trừ không được vượt quá khoản gốc đã duyệt.",
  VEHICLE_NOT_FOUND: "Biển số xe chưa có trong danh sách xe của đơn vị.",
  SHIFT_NOT_DEPOSITABLE: "Ca này chưa đủ điều kiện hoặc đã nằm trong phiếu nộp ngân hàng khác.",
  ALREADY_VOIDED: "Phiếu hoặc khoản này đã bị hủy trước đó.",
  INVALID_STATUS: "Trạng thái hiện tại không cho phép thực hiện thao tác này.",
  ROUTE_HAS_FUTURE_CONTRACT: "Tuyến đã có hợp đồng trong tương lai, không tạo thêm chuyển giao được.",
  LICENSE_DOCUMENT_REQUIRED: "Bắt buộc tải lên ảnh chụp giấy phép kinh doanh vận tải.",
  LICENSE_DOCUMENT_INVALID: "Bản chụp giấy phép không hợp lệ hoặc không phải tệp bạn đã tải lên.",
  COMPANY_TERMINATE_BLOCKED: "Đơn vị chưa đủ điều kiện chấm dứt. Kiểm tra các mục còn vướng.",
  COMPANY_HAS_ACTIVE_ROUTES: "Đơn vị còn tuyến đang có hợp đồng khai thác, chưa chấm dứt được.",
  COMPANY_HAS_UNRECONCILED_SHIFTS: "Đơn vị còn ca chưa đối soát xong, chưa chấm dứt được.",
  COMPANY_HAS_PENDING_EVENTS: "Đơn vị còn lượt từ máy chưa đồng bộ xong, chưa chấm dứt được.",
  ALREADY_RESOLVED: "Mục này đã được xử lý trước đó.",
  PERSONAL_DATA_NOT_ALLOWED: "Ghi chú không được chứa số điện thoại, CCCD hoặc dãy từ 9 chữ số trở lên.",
  REFERRAL_EXISTS: "Khiếu nại này đang có một yêu cầu chuyển Khai thác chờ trả lời.",
  EFFECTIVE_DATE_INVALID: "Ngày hiệu lực phải nằm sau hôm nay.",
  TIMETABLE_EXISTS: "Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.",
  TIMETABLE_ACTIVE: "Lịch chạy đã có hiệu lực nên không sửa hoặc xóa trực tiếp được; hãy tạo phiên bản mới.",
  TIMETABLE_IN_USE: "Lịch chạy đã được dùng để sinh ca nên không sửa hoặc xóa trực tiếp được.",
  CSV_IMPORT_INVALID: "Tệp CSV còn dòng lỗi. Vui lòng xem lại và sửa hết lỗi trước khi nhập.",
  ATTACHMENT_INVALID_TYPE: "Chỉ nhận ảnh JPEG, PNG hoặc WebP.",
  ATTACHMENT_TOO_LARGE: "Mỗi ảnh đính kèm tối đa 5 MB.",
  ATTACHMENT_LIMIT_EXCEEDED: "Mỗi mục chỉ đính kèm tối đa 5 ảnh.",
  ATTACHMENT_INVALID_DATA: "Không đọc được dữ liệu ảnh đính kèm.",
  STOP_BANDS_INVALID: "Các bậc số trạm phải liền nhau, bắt đầu từ 1, không hở và không chồng.",
  TIME_BANDS_OVERLAP: "Các khung giờ giảm giá không được chồng nhau và giờ kết thúc phải sau giờ bắt đầu.",
  NAME_LOCKED_BY_EKYC: "Hồ sơ đã định danh CCCD nên không thể đổi sang tên khác với tên trên giấy tờ.",
  WRONG_OLD_PASSWORD: "Mật khẩu hiện tại không chính xác.",
  PASSWORD_SAME_AS_OLD: "Mật khẩu mới phải khác mật khẩu hiện tại.",
  QR_INVALID: "Không xác thực được mã QR động của khách. Vui lòng yêu cầu khách mở lại mã.",
  QR_EXPIRED: "Mã QR động đã hết hạn. Vui lòng yêu cầu khách mở lại mã mới.",
  DEVICE_CERT_REVOKED: "Chứng chỉ thiết bị của mã QR này đã bị thu hồi. Vui lòng dùng cách xác thực khác.",
  HTTP_ERROR: "Máy chủ đang gặp sự cố. Vui lòng thử lại sau.",
};

/** Câu báo lỗi tiếng Việt theo mã; mã lạ thì dùng câu của màn đang đứng. */
export function friendlyErrorMessage(code: string | undefined, fallback: string): string {
  return (code && MESSAGES[code]) || fallback;
}

/** Nếu là cảnh báo ràng buộc mềm, trả chi tiết server gửi để hiện và mở ô lý do. */
export function softConstraintDetail(err: unknown): string | null {
  const problem = (err as { problem?: { code?: string; detail?: string } } | null)?.problem;
  if (problem?.code !== "SOFT_CONSTRAINT_WARNING") return null;
  return problem.detail?.trim() || MESSAGES.SOFT_CONSTRAINT_WARNING;
}

/** `ApiError` của api-client, đọc theo hình dạng để hàm này chạy được trong test. */
export function errorText(err: unknown, fallback: string): string {
  const soft = softConstraintDetail(err);
  if (soft) return soft;
  const code = (err as { problem?: { code?: string } } | null)?.problem?.code;
  return friendlyErrorMessage(code, fallback);
}
