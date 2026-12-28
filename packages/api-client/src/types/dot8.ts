import type { SupportMessage } from "./dot10";
// --- Đợt 8: BE09 (lịch chạy, điều độ, nghỉ, lương, hỗ trợ, độ đông) & BE10 (đơn vị vận tải, hợp đồng, xe) ---

export interface TimetableItem {
  id: string;
  route_id: string;
  route_ref: string;
  route_name: string;
  direction: "OUT" | "BACK";
  day_type: "WEEKDAY" | "SATURDAY" | "SUNDAY_HOLIDAY";
  mode: "HEADWAY" | "LIST";
  headway_rules: Record<string, unknown>;
  valid_from: string;
  valid_to: string | null;
  trips_count: number;
  affected_shift_dates?: string[];
}

export interface CreateTimetablePayload {
  route_id: string;
  direction: "OUT" | "BACK";
  day_type: "WEEKDAY" | "SATURDAY" | "SUNDAY_HOLIDAY";
  mode: "HEADWAY" | "LIST";
  headway_rules?: Record<string, unknown>;
  departure_times?: string[];
  duration_min?: number;
  valid_from: string;
}

export interface PlannedTripItem {
  id: string;
  departure_time: string;
  arrival_time: string;
}

export interface ShiftPlannedTripItem extends PlannedTripItem {
  direction: "OUT" | "BACK";
}

export interface GeneratedShiftItem {
  id: string;
  vehicle_plate: string | null;
  user_id: string | null;
  start_at: string;
  end_at: string;
  status: string;
  planned_trip_count: number;
}

export interface GenerateShiftsResult {
  idempotent: boolean;
  warnings: string[];
  items: GeneratedShiftItem[];
}

export interface CompanyRouteItem {
  id: string;
  ref: string;
  name: string;
}

export interface DispatchShiftItem {
  id: string;
  company_id: string;
  user_id: string | null;
  user_name: string | null;
  role: "CREW" | "CASHIER";
  duty: "DRIVER" | "ATTENDANT" | null;
  pos_holder?: boolean;
  route: { id: string; ref: string; name: string } | null;
  vehicle_plate: string | null;
  counter_location?: string | null;
  start_at: string;
  end_at: string;
  status: string;
  shift_id: string | null;
  shift_status: string | null;
  planned_trips: number;
  actual_trips: number;
  has_approved_absence?: boolean;
}

export interface ReplacementStaff {
  id: string;
  full_name: string;
  username: string | null;
}

import type { RecordAttachment } from "./qaAttachment";

export interface StaffAbsenceItem {
  id: string;
  user_id: string;
  user_name: string;
  company_id: string;
  from_date: string;
  to_date: string;
  kind: "ANNUAL" | "SICK" | "PERSONAL";
  reason: string | null;
  urgent: boolean;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "EXPIRED";
  reject_reason: string | null;
  reviewed_by_name: string | null;
  created_at: string;
  reviewed_at: string | null;
  affected_shifts_count?: number;
  attachments?: RecordAttachment[];
}

export interface PayRateItem {
  id: string;
  company_id: string;
  duty: "DRIVER" | "ATTENDANT" | "CASHIER";
  unit: "TRIP" | "HOUR";
  rate: number;
  valid_from: string;
  valid_to: string | null;
}

export interface PayBonusRuleItem {
  id: string;
  company_id: string;
  duty: "DRIVER" | "ATTENDANT" | "CASHIER";
  metric: "TRIPS" | "DAYS";
  threshold: number;
  amount: number;
  valid_from: string;
  valid_to: string | null;
  created_by?: string;
  created_at?: string;
}

export interface PayBonusApplied {
  rule_id: string;
  duty: string;
  metric: "TRIPS" | "DAYS";
  threshold: number;
  unit_amount: number;
  achieved_value: number;
  amount: number;
}

export interface PayNextMilestone {
  rule_id: string;
  duty: string;
  metric: "TRIPS" | "DAYS";
  threshold: number;
  amount: number;
  current: number;
  remaining: number;
}

export type PayAdjustmentKind = "ALLOWANCE" | "BONUS" | "BACKPAY" | "CORRECTION";
export type PayAdjustmentStatus = "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN" | "VOIDED";

export interface PayAdjustmentItem {
  id: string;
  company_id: string;
  user_id: string;
  user_name: string;
  month: string;
  kind: PayAdjustmentKind;
  amount: number;
  reason: string;
  corrects_id: string | null;
  status: PayAdjustmentStatus;
  created_by: string;
  created_by_name: string;
  created_at: string;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  voided_by: string | null;
  voided_by_name: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

export interface PayrollDutyBreakdown {
  duty: string;
  shifts_count: number;
  trips_count: number;
  hours: number;
  work_days: number;
  base_pay: number;
  bonus_pay: number;
  missing_rate: boolean;
  bonuses: PayBonusApplied[];
  next_milestones: PayNextMilestone[];
}

export interface PayrollPreviewItem {
  user_id: string;
  full_name: string;
  duty: string;
  duties?: string[];
  shifts_count: number;
  trips_count: number;
  hours: number;
  work_days?: number;
  base_pay?: number;
  bonus_pay?: number;
  adjustment_pay?: number;
  estimated_pay: number;
  missing_rate?: boolean;
  by_duty?: PayrollDutyBreakdown[];
  bonuses?: PayBonusApplied[];
  next_milestones?: PayNextMilestone[];
  approved_adjustments?: PayAdjustmentItem[];
  adjustments?: PayAdjustmentItem[];
}

export interface PayrollPreview {
  month: string;
  total_estimated_pay: number;
  pending_adjustments_count?: number;
  missing_rate_duties?: string[];
  pending_adjustments?: PayAdjustmentItem[];
  items: PayrollPreviewItem[];
}

export interface SupportTicketItem {
  id: string;
  user_id: string;
  user_name: string | null;
  company_id: string;
  device_id: string | null;
  device_name: string | null;
  kind: "ACCOUNT" | "DEVICE" | "NETWORK" | "OTHER";
  description: string;
  during_shift: boolean;
  status: "OPEN" | "IN_PROGRESS" | "WAITING_MANAGER" | "RESOLVED";
  handled_by: string | null;
  handled_by_name: string | null;
  resolution: string | null;
  /** Số mới đã che, chỉ có khi đang chờ Quản lý xác nhận. */
  pending_phone?: string | null;
  created_at: string;
  resolved_at: string | null;
  /** Chỉ trả cho IT ở chi tiết yêu cầu; null khi người gửi không thuộc nhóm IT quản lý. */
  requester?: SupportRequester | null;
  related_devices?: SupportDevice[];
  messages?: SupportMessage[];
  attachments?: RecordAttachment[];
  /** Người đang xem có được nhắn trong yêu cầu không; thiếu trường (server cũ) thì coi như được. */
  can_message?: boolean;
}

export interface SupportRequester {
  user_id: string;
  roles: string[];
  phone_masked: string;
  status: "ACTIVE" | "LOCKED" | "PENDING";
  last_login_at: string | null;
  last_login_device: string | null;
}

export interface SupportDevice {
  id: string;
  name: string | null;
  kind: "POS" | "EXIT_READER" | "COUNTER";
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "REVOKED";
  pairing_code: string | null;
}

export interface SupportTicketAction {
  action: "SEND_RESET_LINK" | "UNLOCK" | "APPROVE_DEVICE" | "REVOKE_DEVICE";
  device_id?: string;
  reason?: string;
  name?: string;
}

export interface LoginHistoryItem {
  at: string;
  last_seen_at: string;
  client: "pos" | "counter" | "staff" | "admin";
  device_label: string | null;
  active: boolean;
  ip_address?: string | null;
  success?: boolean;
  failure_reason?: string | null;
}

export interface CompanyReadiness {
  ready: boolean;
  missing: string[];
  contract_started: boolean;
  managers_logged_in: number;
  it_logged_in: number;
  active_vehicles: number;
}

export interface CompanyContractItem {
  id: string;
  company_id: string;
  contract_no: string;
  award_type: "TENDER" | "ORDER";
  decision_no: string;
  starts_on: string;
  ends_on: string;
  document_url: string | null;
  routes: Array<{
    route_id: string;
    ref: string;
    name: string;
    valid_from: string;
    valid_to: string;
  }>;
}

export interface CompanySummaryBe10 {
  id: string;
  name: string;
  business_code: string;
  address: string;
  legal_representative: string;
  license_no: string;
  license_issued_at: string;
  license_issuer: string;
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "TERMINATED";
  status_reason: string | null;
  active_routes_count: number;
  vehicle_count: number;
  readiness: CompanyReadiness | null;
}

export interface CompanyTerminationBlockers {
  can_terminate: boolean;
  active_routes: number;
  unreconciled_shifts: number;
  pending_events: number;
  reasons: string[];
}

export interface CompanyDetailBe10 extends Omit<CompanySummaryBe10, "active_routes_count" | "readiness"> {
  license_document_url: string | null;
  has_license_document?: boolean;
  active_routes_count?: number;
  open_shifts_count?: number;
  termination_blockers?: CompanyTerminationBlockers;
  readiness: CompanyReadiness;
  contracts: CompanyContractItem[];
}

export interface VehicleItem {
  id: string;
  company_id: string;
  plate: string;
  seats: number;
  badge_no: string;
  badge_expires_on: string;
  badge_expired: boolean;
  status: "ACTIVE" | "INACTIVE";
  has_exit_reader?: boolean;
  company_activated?: boolean;
}

export interface ScheduleAdherenceReport {
  from_date: string;
  to_date: string;
  total_planned: number;
  on_time: number;
  late: number;
  missed: number;
  unscheduled: number;
  adherence_pct: number;
  by_route: Array<{
    route_id: string;
    ref: string;
    name: string;
    planned: number;
    on_time: number;
    late: number;
    missed: number;
    unscheduled: number;
  }>;
}

export interface OfflineSyncReport {
  from_date: string;
  to_date: string;
  total_scans: number;
  offline_scans: number;
  offline_pct: number;
  by_device: Array<{
    device_id: string;
    device_name: string;
    total_scans: number;
    offline_scans: number;
    avg_delay_s: number;
  }>;
}
