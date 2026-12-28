import type { Direction, ExitMethod, FareMode, RouteRef } from "./common";

// --- N2 & BE05 bổ sung ---

export interface PassengerCard {
  id: string;
  uid: string;
  card_type: "STANDARD" | "CONCESSION";
  status: "ACTIVE" | "LOCKED" | "RETURNED";
  owner_user_id: string;
  managed_by_user_id: string | null;
  deposit_amount: number;
  expiry_date: string | null;
  issued_at: string | null;
  locked_at: string | null;
  owner_name?: string | null;
  balance?: number | null;
  debt_balance?: number | null;
}

export interface PassengerCardsResponse {
  owned: PassengerCard[];
  managed: PassengerCard[];
}

export interface ReportLostCardRequest {
  otp_challenge_id: string;
  code: string;
  reason?: string;
}

export interface RevealPhoneResponse {
  phone: string;
}

export interface HoldAndNotifyRequest {
  note: string;
}

export interface NotifyDiscrepancyRequest {
  recipient_user_id?: string | null;
  note: string;
}

// --- BE07: Giá đầy đủ, vé kỳ, xác nhận xuống, vị trí xe ---

export interface FarePreview {
  route: RouteRef;
  fare_mode: FareMode;
  direction: Direction;
  from_seq: number | null;
  to_seq: number | null;
  stops_count: number | null;
  max_fare: number;
  fare_by_stops: number;
  off_peak_percent: number;
  concession: "NONE" | "ELDERLY" | "STUDENT";
  final_fare: number;
  rule_applied: string;
  exit_methods: ExitMethod[];
  lines: Array<{ label: string; amount: number }>;
}

export interface RouteCrowding {
  route_id: string;
  level: "LOW" | "MEDIUM" | "HIGH" | "UNKNOWN";
  label: string;
  occupancy_pct: number | null;
  updated_at: string | null;
}

export type PassKind = "DAY" | "WEEK" | "MONTH_ROUTE" | "MONTH_ALL";

export interface PassOption {
  id: string;
  kind: PassKind;
  name: string;
  /** Giá thật bị trừ (đã giảm nếu là HSSV). */
  price: number;
  original_price?: number;
  /** % giảm HSSV đang áp; 0 = không giảm. */
  student_percent?: number;
  fare_group_id: string | null;
  activate_days: number;
  requires_route: boolean;
}

export interface PassengerPass {
  id: string;
  kind: PassKind;
  price: number;
  status: "NOT_ACTIVATED" | "ACTIVE" | "EXPIRED" | "CANCELLED";
  purchased_at: string;
  activated_at: string | null;
  activate_before: string;
  valid_until: string | null;
  cancelled_at: string | null;
  fare_group_id: string | null;
  route_ids: string[];
  route_refs: RouteRef[];
}

export interface PurchasePassRequest {
  kind: PassKind;
  fare_group_id?: string | null;
  route_id?: string | null;
}

export interface ActiveTrip {
  scan_on_id: string;
  trip_id: string | null;
  route: RouteRef;
  direction: Direction;
  vehicle_plate: string | null;
  boarded_at: string;
  board_stop: { seq: number; name: string; lat: number; lng: number } | null;
  fare_charged: number;
  exit_methods: ExitMethod[];
  countdown_seconds: number;
  second_measure_seconds: number;
  radius_m: number;
  max_accuracy_m: number;
  poll_interval_seconds: number;
  wait_seconds: number;
  is_offline_pending?: boolean;
}

export interface ExitSample {
  lat: number;
  lng: number;
  accuracy_m: number;
  measured_at: string;
}

export interface ExitConfirmRequest {
  exit_id: string;
  scan_on_id?: string | null;
  lat1: number;
  lng1: number;
  accuracy1_m: number;
  measured_at1: string;
  lat2: number;
  lng2: number;
  accuracy2_m: number;
  measured_at2: string;
  is_mocked?: boolean;
  offline_samples?: ExitSample[];
  /** Chữ ký khóa thiết bị trên chuỗi TBEXIT1 (moc-2-3.md). Server bắt buộc; chỉ thiếu ở bản lưu trước khi ký. */
  signature?: string;
}

export type ExitConfirmStatus = "REFUNDED" | "WAITING_BUS" | "PENDING_OFFLINE_ON" | "REJECTED";

export interface ExitConfirmResult {
  status: ExitConfirmStatus;
  duplicate?: boolean;
  reason_code?: string | null;
  message: string;
  scan_off_id?: string | null;
  gps_check?: "THREE_WAY" | "PHONE_ONLY" | null;
  bus_distance_m?: number | null;
  stop_off?: { seq: number; name: string } | null;
  stops_traveled?: number | null;
  original_fare?: number | null;
  final_fare?: number | null;
  refund_amount?: number | null;
  wallet_balance?: number | null;
  debt_balance?: number | null;
}

export interface TripRatingRequest {
  crowd?: "LOW" | "MEDIUM" | "HIGH" | null;
  stars?: number | null;
}

export interface VehiclePositionPayload {
  trip_id?: string | null;
  vehicle_plate?: string | null;
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  recorded_at: string;
}

export interface PhoneOnlyExitReport {
  from_date: string;
  to_date: string;
  total_app_exits: number;
  phone_only_exits: number;
  phone_only_pct: number;
  by_route: Array<{
    route_id: string;
    ref: string;
    name: string;
    total_app_exits: number;
    phone_only_exits: number;
    phone_only_pct: number;
  }>;
}

// --- BE13: eKYC giả lập, HSSV, trẻ em, thông báo, khiếu nại ---

export interface EkycVerifyRequest {
  cccd_number: string;
  birth_year: number;
  birth_date?: string | null;
  full_name?: string | null;
  hometown?: string | null;
  qr_verified?: boolean;
  cccd_front_base64?: string | null;
  cccd_back_base64?: string | null;
  selfie_base64?: string | null;
}

export interface EkycVerifyResult {
  ekyc_verified: boolean;
  ekyc_status?: "NONE" | "AUTO_APPROVED" | "PENDING_REVIEW" | "APPROVED" | "REVOKED";
  full_name?: string | null;
  birth_year: number;
  birth_date?: string | null;
  hometown?: string | null;
  has_cccd_evidence?: boolean;
  concession: "NONE" | "ELDERLY" | "STUDENT";
  concession_label: string | null;
}

export interface ConcessionApplication {
  id: string;
  user_id: string;
  full_name?: string | null;
  phone_masked?: string;
  kind: "STUDENT";
  school: string;
  school_year: string;
  status: "SUBMITTED" | "APPROVED" | "REJECTED";
  reject_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  has_document: boolean;
  has_cccd_document?: boolean;
  received_by: string | null;
  reviewed_by: string | null;
}

export interface CreateConcessionApplicationRequest {
  school: string;
  school_year: string;
  document_base64: string;
  cccd_document_base64?: string | null;
  filename?: string;
}

export interface ReviewConcessionApplicationRequest {
  decision: "APPROVED" | "REJECTED";
  reject_reason?: string | null;
}

export interface ChildPass {
  id: string;
  display_name: string;
  birth_date: string;
  qr_version: number;
  status: "ACTIVE" | "LOCKED" | "EXPIRED";
  valid_until: string;
  qr_payload: string;
  daily_limit: number;
  remind_renew: boolean;
  today_count?: number;
  last_scan_at?: string | null;
}

export interface CreateChildPassRequest {
  display_name: string;
  birth_date: string;
}

export interface PassengerNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  created_at: string;
  read_at: string | null;
}

export interface PassengerComplaint {
  id: string;
  number: number;
  reason: string;
  description: string;
  status: "OPEN" | "WAITING_ADMIN" | "ACCEPTED" | "REJECTED";
  reply: string | null;
  refund_amount: number | null;
  scan_ids: string[];
  created_at: string;
  closed_at: string | null;
}

export interface CreateComplaintRequest {
  reason: string;
  description: string;
  scan_ids: string[];
}

export interface PublicStop {
  name: string;
  lat: number;
  lng: number;
}

export interface PublicStops {
  stops: PublicStop[];
  routes: Record<string, number[]>;
}
