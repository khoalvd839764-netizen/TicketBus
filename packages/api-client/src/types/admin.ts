import type { CompanyRef, DeviceKind, DeviceStatus, Direction, Page, RoleGrant, RouteRef, ScanMethod, SessionInfo, PageQuery } from "./common";

export interface AdminMe {
  session: SessionInfo;
  company: CompanyRef | null;
  /** Số nhân viên của đơn vị, để đối chiếu ở AG3, AG4; null với người của Trung tâm. */
  staff_count: number | null;
}

// ---------- Tài khoản ----------
export type UserStatus = "PENDING" | "ACTIVE" | "LOCKED" | "DELETED";

export interface AdminUser {
  id: string;
  full_name: string | null;
  username: string | null;
  /** Đã che ở server, chỉ còn 3 số cuối. */
  phone: string;
  pending_phone: string | null;
  /** Người đề nghị đổi số và lúc đề nghị (AD5). */
  pending_phone_requested_by_name: string | null;
  pending_phone_requested_at: string | null;
  company_id: string | null;
  company_name: string | null;
  roles: RoleGrant[];
  status: UserStatus;
  created_at: string;
  created_by: string | null;
  last_login_at: string | null;
  /** Tên máy của lần đăng nhập gần nhất (AD5, AF5). */
  last_login_device: string | null;
  /** Giờ làm tuần này (AD4, AF3); null với tài khoản cấp quản lý. */
  week_hours: number | null;
}

/** Admin thấy tài khoản cấp quản lý; vai trò khác thấy nhân viên trong phạm vi. */
export interface UserQuery extends PageQuery {
  q?: string;
  status?: UserStatus;
}

export interface CreateUserRequest {
  phone: string;
  full_name: string;
  username?: string;
  /** Chỉ Admin gửi, khi tạo Quản lý đơn vị hoặc IT đơn vị. */
  company_id?: string;
  roles: RoleGrant[];
}

export interface UpdateUserRequest {
  full_name?: string;
  roles?: RoleGrant[];
}

export interface OffboardCheck {
  can_offboard: boolean;
  conditions: Array<{ code: "NO_OPEN_SHIFT" | "SHIFTS_SETTLED" | "SIGNED_OUT_OF_DEVICES"; ok: boolean; detail: string | null }>;
}

export interface AdminSession extends SessionInfo {
  company_name: string | null;
  created_at: string;
  /** Cùng người có phiên trên hai máy. */
  multi_device: boolean;
  is_current: boolean;
  /** Ca hôm nay khớp với phiên trên POS, máy quầy (AF9). */
  shift_match: { start_at: string; route_ref: string | null; counter_location: string | null } | null;
}

// ---------- Thiết bị ----------
export interface AdminDevice {
  id: string;
  kind: DeviceKind;
  name: string | null;
  status: DeviceStatus;
  /** Chỉ có khi chờ duyệt. */
  pairing_code: string | null;
  attached_to: string | null;
  vehicle_plate?: string | null;
  suspicious: boolean;
  enrolled_at: string;
  approved_at?: string | null;
  approved_by_name?: string | null;
  last_used_at: string | null;
  last_user_name: string | null;
  /** Ca hôm nay của người đăng nhập đầu tiên, chỉ có khi chờ duyệt. */
  requested_shift: { start_at: string; route_ref: string | null; counter_location: string | null } | null;
  approved_in_emergency: boolean;
  decision_note: string | null;
  suspended_at?: string | null;
  revoked_at?: string | null;
  /** Lần máy liên lạc với server gần nhất. */
  last_contact_at?: string | null;
  app_version?: string | null;
  battery_pct?: number | null;
  /** Số lượt chưa đồng bộ lúc máy báo; không kèm tiền. */
  pending_count?: number | null;
  /** Phiên bản danh sách chặn POS đã tải. */
  blacklist_version?: number | null;
  /** Phiên bản danh sách chặn mới nhất trên máy chủ. */
  server_blacklist_version?: number | null;
  /** Độ lệch giờ (server_ms - device_ms). Dương = đồng hồ máy chậm hơn máy chủ. */
  clock_offset_ms?: number | null;
  /** True khi |clock_offset_ms| > 5 phút. */
  clock_skew_warning?: boolean;
}

export interface UnitAuditLog {
  id: string;
  at: string;
  action: string;
  entity: string;
  actor_name: string | null;
  target_name: string | null;
  reason: string | null;
  reference: string | null;
  roles_before?: string[] | null;
  roles_after?: string[] | null;
}

export interface UnitAuditQuery extends PageQuery {
  group?: "account" | "device" | "session";
  from?: string;
  to?: string;
}

export interface DeviceStatusReport {
  app_version: string;
  pending_count: number;
  battery_pct?: number;
  blacklist_version?: number;
  device_time_ms?: number;
}

export interface DeviceQuery extends PageQuery {
  q?: string;
  status?: DeviceStatus;
  kind?: DeviceKind;
  company_id?: string;
}

export interface DevicePage extends Page<AdminDevice> {
  /** Đếm toàn đơn vị, không theo bộ lọc (AE1, AF6). */
  counts: { POS: number; EXIT_READER: number; COUNTER: number; PENDING: number };
}

export interface ApproveDevicesRequest {
  items: Array<{ device_id: string; name: string }>;
  /** Bắt buộc khi Quản lý đơn vị duyệt khẩn cấp. */
  emergency_reason?: string;
}

export interface ApproveDevicesResponse {
  results: Array<{ device_id: string; ok: boolean; error_code: string | null }>;
}

// ---------- Phân ca ----------
export interface AdminAssignment {
  id: string;
  user_id: string;
  user_name: string;
  role: "CREW" | "CASHIER";
  duty: "DRIVER" | "ATTENDANT" | null;
  pos_holder: boolean;
  route: RouteRef | null;
  vehicle_plate: string | null;
  counter_location: string | null;
  start_at: string;
  end_at: string;
  status: "DRAFT" | "PUBLISHED" | "OPEN" | "DONE" | "NEEDS_REPLACEMENT" | "CANCELLED";
}

export interface AssignmentQuery extends PageQuery {
  /** YYYY-MM-DD của thứ Hai đầu tuần. */
  week_start?: string;
}

export interface CreateAssignmentRequest {
  user_id: string;
  role: "CREW" | "CASHIER";
  duty?: "DRIVER" | "ATTENDANT";
  pos_holder: boolean;
  route_id?: string;
  vehicle_plate?: string;
  counter_location?: string;
  start_at: string;
  end_at: string;
  override_reason?: string;
}

// ---------- Đối soát ca ----------
interface AdminShiftBase {
  id: string;
  slip_code: string;
  user_id: string;
  user_name: string;
  role: "CREW" | "CASHIER";
  duty: "DRIVER" | "ATTENDANT" | null;
  company_id: string;
  route: RouteRef | null;
  vehicle_plate: string | null;
  device_name: string;
  opened_at: string;
}

export interface OpenAdminShift extends AdminShiftBase {
  status: "OPEN";
  device_last_seen_at: string | null;
}

/** Chờ nhập tiền: cố ý không có số phải nộp hay số vé lẻ. */
export interface AwaitingCashShift extends AdminShiftBase {
  status: "CLOSED";
  closed_at: string;
  overdue: boolean;
  force_closed: boolean;
}

export type Resolution = "PAID_BACK" | "MISCOUNT" | "COMPANY_BEARS";

export interface SettledShift extends AdminShiftBase {
  status: "RECONCILED" | "DISCREPANCY";
  closed_at: string;
  force_closed: boolean;
  ticket_count: number;
  expected_cash: number;
  received_cash: number;
  /** Thực nhận trừ phải nộp. */
  difference: number;
  received_by_name: string;
  received_at: string;
  received_note: string | null;
  /** Số vé in lại (AE2); null khi server chưa có dữ liệu in. */
  reprint_count: number | null;
  resolution: Resolution | null;
  discrepancy_reason: string | null;
  resolved_by_name: string | null;
  /** false khi bạn là người nộp hoặc người nhận tiền ca này (AE14). */
  can_resolve: boolean;
}

export type AdminShift = OpenAdminShift | AwaitingCashShift | SettledShift;

export interface ShiftQuery extends PageQuery {
  status: AdminShift["status"];
  /** YYYY-MM-DD; bỏ trống = mọi ngày. */
  date?: string;
  /** Chỉ với DISCREPANCY: false = chưa xử lý. */
  resolved?: boolean;
}

export type ShiftCounts = Record<"open" | "awaiting_cash" | "discrepancy" | "reconciled", number>;

export interface ForceCloseRequest {
  reason_code: "DEVICE_BROKEN" | "DEVICE_LOST" | "OTHER";
  note: string;
  /** Gửi true sau khi người dùng đọc cảnh báo DEVICE_RECENTLY_SEEN. */
  confirm_recent_contact?: boolean;
}

export interface ReasonRequest {
  reason: string;
}

export interface PhoneChangeRequest {
  new_phone: string;
  reason: string;
  replace_pending?: boolean;
}

export interface SelfPhoneChangeOtpRequest {
  new_phone: string;
}

export interface SelfPhoneChangeConfirmRequest {
  new_phone: string;
  challenge_id: string;
  code: string;
  reason?: string;
}

export interface ReceiveCashRequest {
  received_cash: number;
  note?: string;
}

export interface ResolveShiftRequest {
  resolution: Resolution;
  reason: string;
}

export interface ResolveReviewFlagRequest {
  status: "DISMISSED" | "CONFIRMED";
  conclusion: string;
  card_action?: "HOLD_AND_NOTIFY" | "LOCK_AND_NOTIFY" | "UNLOCK" | null;
  notify_message?: string | null;
}

// ---------- Thẻ, chặn, nợ ----------
export interface BlockedItem {
  id: string;
  target_type: "CARD" | "USER" | "DEVICE" | "CHILD_PASS";
  target_id: string;
  /** Vd "Thẻ 4821", số điện thoại đã che. */
  label: string;
  reason: "LOST" | "DEBT" | "SUSPECTED_CLONE" | "RETURNED" | "REPLACED" | "LOCKED_BY_OWNER";
  debt: number;
  blocked_at: string;
  state: "BLOCKED" | "UNDER_REVIEW" | "LOCKED";
}

export interface DebtAccount {
  user_id: string;
  phone_masked: string;
  debt: number;
  scan_count: number;
  routes: RouteRef[];
  since: string;
}

export interface DebtPage {
  items: DebtAccount[];
  next_cursor: string | null;
  total_accounts: number;
  total_debt: number;
}

export interface AdminCard {
  id: string;
  /** 4 ký tự cuối của mã thẻ. */
  uid_suffix: string;
  owner_phone_masked: string;
  manager_phone_masked: string | null;
  card_type: "STANDARD" | "CONCESSION";
  status: "ACTIVE" | "LOCKED" | "RETURNED";
  under_review: boolean;
  /** null: thẻ cũ không rõ ngày phát. */
  issued_at: string | null;
}

export interface ScanEvidence {
  scan_id: string | null;
  device_seq: number | null;
  scanned_at: string | null;
  method: ScanMethod | null;
  route: RouteRef | null;
  vehicle_plate: string | null;
  direction: Direction | null;
  stop_name: string | null;
  /** Ghi chú của hệ thống, vd "Cách lượt trước 2 phút, khác xe" (AC8). */
  note: string | null;
  /** true: server chưa nhận được sự kiện mang số thứ tự này. */
  missing: boolean;
}

export interface AdminCardDetail extends AdminCard {
  locked_at: string | null;
  lock_reason: BlockedItem["reason"] | null;
  balance: number;
  suspicious_scans: ScanEvidence[];
}

// ---------- Nghi vấn ----------
export interface ReviewFlag {
  id: string;
  kind:
    | "CARD_TWO_BUSES"
    | "QR_TWO_BUSES"
    | "CCCD_TWO_BUSES"
    | "CHILD_TWO_BUSES"
    | "CHILD_OVER_LIMIT"
    | "MANUAL_HIGH"
    | "CHAIN_GAP"
    | "EXIT_NOT_ON_ROUTE"
    | "MOCK_LOCATION";
  target_type: "CARD" | "USER" | "DEVICE" | "SHIFT" | "CHILD_PASS";
  target_label: string;
  scan_count: number;
  occurred_at: string;
  status: "OPEN" | "DISMISSED" | "CONFIRMED";
  conclusion: string | null;
}

/**
 * `evidence` của cờ MANUAL_HIGH khi tỷ lệ lượt thủ công và CCCD của ca vượt ngưỡng.
 * Số lượt là null khi ca chưa nhận tiền, vì suy ra được số vé lẻ.
 */
export interface ManualHighRatioEvidence {
  reason: "HIGH_RATIO";
  total_scans: number | null;
  manual_scans: number | null;
  cccd_scans: number | null;
  percent: number;
  min_scans: number;
  max_percent: number;
}

export interface ReviewFlagSupportTicket {
  id: string;
  status: "OPEN" | "IN_PROGRESS" | "WAITING_MANAGER" | "RESOLVED";
  resolution: string | null;
  handled_by_name: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface ReviewFlagDetail extends ReviewFlag {
  target_id?: string;
  card_status?: "ACTIVE" | "LOCKED" | "RETURNED" | null;
  evidence?: ManualHighRatioEvidence | null;
  company: CompanyRef | null;
  user_name: string | null;
  /** Số lượt thiếu và tổng lượt của ca (AC10); null khi không áp dụng. */
  missing_count: number | null;
  shift_scan_count: number | null;
  scans: ScanEvidence[];
  support_ticket?: ReviewFlagSupportTicket | null;
  company_seen_at?: string | null;
  company_seen_by_name?: string | null;
}

// ---------- Tổng quan, báo cáo ----------
export type CrowdingLevel = "LOW" | "MEDIUM" | "HIGH" | "UNKNOWN";

export interface DashboardCompare {
  /** Thu qua ví từ 00:00 đến as_of hôm nay. */
  wallet_today: number;
  /** Thu qua ví cùng thứ tuần trước, từ 00:00 đến cùng giờ phút. */
  wallet_prev_week: number;
}

export interface DashboardTopRoute {
  route_id: string;
  ref: string;
  name: string;
  rides: number;
  revenue: number | null;
  crowding: CrowdingLevel;
}

/** Phạm vi lấy từ phiên. Số liệu của mốc 2 bổ sung ở FE08. */
export interface Dashboard {
  date: string;
  as_of: string;
  /** null với người chỉ giữ phạm vi Vé và khách hàng. */
  revenue: number | null;
  rides: number;
  free_rides: number;
  offline_ratio: number;
  open_shifts: number;
  /** null với người chỉ giữ phạm vi Vé và khách hàng. */
  discrepancy_shifts: number | null;
  /** null với Quản lý đơn vị và người chỉ giữ phạm vi Khai thác. */
  debt: { total: number; accounts: number } | null;
  open_review_flags: number | null;
  /** Doanh thu cùng thứ tuần trước (AA1); null với người chỉ giữ Vé và khách hàng. */
  revenue_prev_week: number | null;
  compare: DashboardCompare | null;
  /** Tối đa 5 tuyến nhiều lượt nhất trong ngày; null với phạm vi đơn vị. */
  top_routes: DashboardTopRoute[] | null;
  /** Tuyến có tỷ lệ lượt mất mạng cao nhất. */
  top_offline_route: RouteRef | null;
  rides_by_hour: Array<{ hour: number; rides: number }>;
  /** Theo đơn vị với Trung tâm và Admin, theo tuyến với Quản lý đơn vị. */
  breakdown: Array<{
    key: string;
    label: string;
    route_name?: string | null;
    rides: number;
    revenue: number | null;
    offline_ratio: number;
    open_shifts: number;
  }>;
}

export interface DashboardAttention {
  as_of: string;
  open_sos: number;
  change_requests: {
    total: number;
    actionable: number;
    overdue: number;
    nearest_effective_from: string | null;
  };
  pending_users: number;
  pending_phone_changes: number;
  discrepancy_shifts: number;
  open_review_flags: number;
}

export type CompanyAttentionKind =
  | "SOS"
  | "SHIFT_NEEDS_REPLACEMENT"
  | "PENDING_DEVICE"
  | "OVERDUE_CASH"
  | "DISCREPANCY_SHIFT"
  | "PENDING_ABSENCE"
  | "PENDING_PAY_ADJUSTMENT"
  | "PENDING_PHONE_CHANGE"
  | "OPEN_FEEDBACK"
  | "SHIFT_VIOLATION";

export interface CompanyAttentionItem {
  id: string;
  kind: CompanyAttentionKind;
  flag_id?: string | null;
  urgent: boolean;
  time_label: string;
  title: string;
  action_label: string | null;
  action_path: string | null;
  waiting_other_manager: boolean;
}

export interface CompanyAttention {
  as_of: string;
  counts: {
    sos: number;
    dispatch: number;
    cash: number;
    payroll: number;
    staff: number;
  };
  items: CompanyAttentionItem[];
}

export type CenterOpsAttentionKind =
  | "SOS"
  | "COMPANY_SUSPENDED"
  | "CONTRACT_EXPIRING"
  | "ROUTE_MISSED_TRIPS"
  | "CHANGE_REQUEST_OVERDUE"
  | "CHANGE_REQUEST_REJECTED"
  | "OPS_REFERRAL"
  | "DISCREPANCY_SHIFT";

export type CenterCareAttentionKind =
  | "SOS"
  | "COMPLAINT_OVERDUE"
  | "COMPLAINT_DUE_SOON"
  | "REFUND_RETURNED"
  | "OPS_REFERRAL_ANSWERED"
  | "PENDING_CONCESSION"
  | "PENDING_EKYC"
  | "OPEN_REVIEW_FLAG";

export interface CenterAttentionItem<K extends string = string> {
  id: string;
  kind: K;
  urgent: boolean;
  due_at: string | null;
  time_label: string;
  title: string;
  action_label: string;
  action_path: string;
}

export interface CenterOpsAttention {
  counts: {
    sos: number;
    companies: number;
    routes: number;
    requests: number;
    discrepancy_shifts: number;
    referrals?: number;
  };
  items: Array<CenterAttentionItem<CenterOpsAttentionKind>>;
}

export interface CenterCareAttention {
  counts: {
    sos: number;
    complaints: number;
    concessions: number;
    ekyc: number;
    review_flags: number;
  };
  items: Array<CenterAttentionItem<CenterCareAttentionKind>>;
}

export interface CenterAttention {
  as_of: string;
  ops: CenterOpsAttention | null;
  care: CenterCareAttention | null;
}

export interface ComplaintsReportRow {
  reason: "DOUBLE_CHARGE" | "WRONG_FARE" | "NO_EXIT_REFUND" | "NOT_MY_TRIP" | "OTHER";
  total: number;
  open: number;
  waiting_admin: number;
  accepted: number;
  rejected: number;
  overdue: number;
  refunded_amount: number;
}

export interface ComplaintsReport {
  from_date: string;
  to_date: string;
  totals: {
    total: number;
    open: number;
    waiting_admin: number;
    accepted: number;
    rejected: number;
    overdue: number;
    refunded_amount: number;
    total_rides?: number;
    complaint_rate?: number | null;
    acceptance_rate?: number | null;
    avg_refund_amount?: number;
  };
  by_reason: ComplaintsReportRow[];
}

export interface ServiceQualityBucket {
  total_feedback: number;
  open_feedback: number;
  by_kind: {
    ATTITUDE: number;
    SKIPPED_STOP: number;
    LOST_ITEM: number;
    OTHER: number;
  };
  confirmed_violations: number;
}

export interface ServiceQualityCompanyRow extends ServiceQualityBucket {
  company_id: string;
  company_name: string;
}

export interface ServiceQualityRouteRow extends ServiceQualityBucket {
  route_id: string;
  ref: string;
  name: string;
  company_id: string;
  company_name: string;
}

export interface ServiceQualityReport {
  from_date: string;
  to_date: string;
  totals: ServiceQualityBucket;
  by_company: ServiceQualityCompanyRow[];
  by_route: ServiceQualityRouteRow[];
}

export interface ReportRows {
  revenue: { paid_rides: number; free_rides: number; revenue: number; trips: number; offline_ratio: number };
  debt: { incurred: number; collected: number; outstanding: number; accounts: number };
  reconciliation: { closed_shifts: number; expected_cash: number; received_cash: number; difference: number; discrepancy_shifts: number; forced_closures: number };
  offline: { rides: number; offline_rides: number; offline_ratio: number };
}
export type ReportKind = keyof ReportRows;

export interface ReportQuery {
  /** YYYY-MM-DD, tính cả hai đầu. */
  from: string;
  to: string;
  group_by: "company" | "route";
}

export interface DebtAgingBucket {
  bucket: "0_7" | "8_30" | "31_90" | "OVER_90";
  label: string;
  accounts: number;
  outstanding: number;
}

export interface Report<K extends ReportKind> extends ReportQuery {
  kind: K;
  totals: ReportRows[K];
  rows: Array<{ key: string; label: string; route_name?: string | null } & ReportRows[K]>;
  aging?: DebtAgingBucket[];
}

// ---------- Lọc, tìm kiếm ----------
/** `q`: số thẻ hoặc số điện thoại. */
export interface SearchQuery extends PageQuery {
  q?: string;
}

export interface CardQuery extends SearchQuery {
  status?: AdminCard["status"];
}

export interface ReviewFlagQuery extends PageQuery {
  status?: ReviewFlag["status"];
}

// ---------- Đơn vị ----------
export interface AdminCompany extends CompanyRef {
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "TERMINATED";
  /** Số Quản lý đơn vị đang hoạt động; chỉ Admin nhận. */
  manager_count: number | null;
}

export interface ReportWrongCompanyRequest {
  claimed_company_id: string;
}
