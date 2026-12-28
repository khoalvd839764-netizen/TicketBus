import type { RecordAttachment } from "./qaAttachment";

// --- BE08: Duyệt thay đổi, nhật ký, khiếu nại, tắt khẩn cấp xác nhận xuống ---

export type ChangeKind = "FARE" | "POLICY" | "ROUTE" | "REFUND" | "COMPANY" | "PAYEE";

export interface PayeeAccount {
  bank_bin: string;
  account_number: string;
  account_name: string;
}

export interface PayeeAccountState {
  current: (PayeeAccount & { bank_name: string }) | null;
  pending_request_id: string | null;
  banks: Array<{ bin: string; name: string }>;
}
export type ChangeStatus = "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export type CompanyChangeAction =
  | "NEW_COMPANY"
  | "ADD_CONTRACT"
  | "ROUTE_TRANSFER"
  | "REOPEN"
  | "TERMINATE";

export interface CompanyChangeDisplay {
  action: CompanyChangeAction;
  company?: { id: string | null; name: string | null } | null;
  from_company?: { id: string; name: string } | null;
  to_company?: { id: string; name: string } | null;
  route?: { id: string; ref: string; name: string } | null;
  routes?: Array<{ id: string; ref: string; name: string }>;
}

export interface ChangeRequestItem {
  id: string;
  kind: ChangeKind;
  complaint_id: string | null;
  company_id: string | null;
  target_key: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string;
  decision_no: string | null;
  effective_from: string | null;
  created_by: string;
  created_by_name: string | null;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  status: ChangeStatus;
  reject_reason: string | null;
  created_at: string | null;
  reviewed_at: string | null;
  affected_routes?: Array<{ id: string; ref: string; name: string }>;
  company_change?: CompanyChangeDisplay | null;
}

export interface CreateChangeRequestPayload {
  kind: ChangeKind;
  target_key: string;
  company_id?: string | null;
  after: Record<string, unknown>;
  reason: string;
  decision_no?: string | null;
  effective_from?: string | null;
  submit?: boolean;
}

export interface UpdateChangeRequestPayload {
  after?: Record<string, unknown>;
  reason?: string;
  decision_no?: string | null;
  effective_from?: string | null;
}

export interface ChangeMetaFareGroup {
  id: string;
  name: string;
  base_fare: number;
  valid_from: string | null;
  stop_bands: Array<{ from_stops: number; to_stops: number | null; fare: number }>;
}

export interface ChangeMetaPassPrice {
  id: string;
  kind: "DAY" | "WEEK" | "MONTH_ROUTE" | "MONTH_ALL";
  fare_group_id: string | null;
  fare_group_name: string | null;
  price: number;
  valid_from: string;
}

export interface ChangeMetaTimeBand {
  start_time: string;
  end_time: string;
  discount_percent: number;
}

export interface ChangeMetaRoute {
  id: string;
  ref: string;
  name: string;
  subsidized: boolean;
  fare_group_id: string | null;
  fare_group_name: string | null;
  fare_mode: string | null;
  exit_methods: string | null;
  exit_methods_suspended: string | null;
  valid_from: string | null;
}

export interface ChangeRequestMeta {
  today: string;
  fare_groups: ChangeMetaFareGroup[];
  policies: Array<{ key: string; value: string; valid_from: string }>;
  pass_prices: ChangeMetaPassPrice[];
  time_bands: ChangeMetaTimeBand[];
  routes: ChangeMetaRoute[];
  pending: ChangeRequestItem[];
}

export interface AuditLogItem {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  reference: string | null;
  at: string;
}

export type ComplaintStatus = "OPEN" | "WAITING_ADMIN" | "ACCEPTED" | "REJECTED";

export interface AdminComplaintSummary {
  id: string;
  number: number;
  user_id: string;
  user_name: string;
  user_phone_masked: string;
  channel: "APP" | "COUNTER";
  reason: string;
  description: string | null;
  status: ComplaintStatus;
  reply: string | null;
  refund_amount: number | null;
  scan_count: number;
  due_at: string | null;
  created_at: string;
  closed_at: string | null;
  admin_returned?: boolean;
  admin_reject_reason?: string | null;
}

export type OpsReferralKind = "FARE" | "STOP" | "SCHEDULE";

export interface OpsReferralItem {
  id: string;
  complaint_number: number;
  route_id: string;
  route_ref: string;
  route_name: string;
  kind: OpsReferralKind;
  note: string;
  status: "OPEN" | "ANSWERED";
  created_at: string;
  answer: string | null;
  answered_by_name: string | null;
  answered_at: string | null;
}

export interface ComplaintReferralItem {
  id: string;
  route_id: string;
  route_ref: string;
  route_name: string;
  kind: OpsReferralKind;
  note: string;
  status: "OPEN" | "ANSWERED";
  created_at: string;
  answer: string | null;
  answered_by_name: string | null;
  answered_at: string | null;
}

export interface AdminComplaintScan {
  scan_log_id: string;
  scanned_at: string | null;
  method: string;
  route_id?: string | null;
  route_ref: string | null;
  route_name: string | null;
  direction: string | null;
  stop_seq?: number | null;
  stop_name?: string | null;
  exit_stop_seq?: number | null;
  exit_stop_name?: string | null;
  exit_scanned_at?: string | null;
  original_fare: number;
  original_rule: string | null;
  fare: number;
  fare_rule: string | null;
  complaint_refunded: number;
  refundable: number;
  gps_check: string | null;
  bus_distance_m: number | null;
  recalc_status?: "OK" | "UNAVAILABLE";
  recalculated_fare?: number | null;
  recalculated_rule?: string | null;
  recalc_diff?: number | null;
  recalc_note?: string | null;
}

export interface AdminComplaintDetail {
  id: string;
  number: number;
  user_id: string;
  user_name: string;
  user_phone_masked: string;
  channel: "APP" | "COUNTER";
  reason: string;
  description: string | null;
  status: ComplaintStatus;
  reply: string | null;
  refund_amount: number | null;
  handled_by: string | null;
  handled_by_name: string | null;
  due_at: string | null;
  created_at: string;
  closed_at: string | null;
  scans: AdminComplaintScan[];
  attachments?: RecordAttachment[];
  total_refundable: number;
  same_day_scans: Array<{
    scan_log_id: string;
    scanned_at: string;
    tap: string;
    method: string;
    route_ref: string | null;
    fare: number;
    fare_rule: string | null;
    complaint_refunded: number;
  }>;
  pos_events: Array<{
    event_id: string;
    event_type: string;
    seq: number;
    device_id: string;
    occurred_at: string | null;
    status: string;
    reject_code: string | null;
  }>;
  refunded_30d: number;
  refund_approval_limit: number;
  admin_returned?: boolean;
  admin_reject_reason?: string | null;
  referrals?: ComplaintReferralItem[];
  change_request: {
    id: string;
    status: ChangeStatus;
    reject_reason?: string | null;
    reviewed_at?: string | null;
    reviewed_by_name?: string | null;
    refund_amount?: number | null;
  } | null;
}

export interface ResolveComplaintPayload {
  decision: "ACCEPTED" | "REJECTED";
  refund_amount?: number;
  reply?: string;
}

// --- Lịch chạy (chỉ mock ở Đợt 7; BE09 triển khai thật ở Đợt 8) ---
export interface TimetableMockItem {
  id: string;
  route_ref: string;
  route_name: string;
  day_type: "WEEKDAY" | "SATURDAY" | "SUNDAY_HOLIDAY";
  direction: "OUT" | "BACK";
  first_time: string;
  last_time: string;
  headway_min: number;
  peak_headway_min: number;
  trips_count: number;
  valid_from: string;
}
