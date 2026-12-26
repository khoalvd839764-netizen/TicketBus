import type { DeviceKind, DeviceProof, Direction, ExitMethod, FareMode, RouteRef, ScanMethod, TokenResponse } from "./common";

export interface PosLoginRequest {
  username: string;
  password: string;
  device: DeviceProof;
  /** Chỉ khi IT đơn vị chuẩn bị máy trước: đặt tên máy. */
  device_name?: string;
  /** Chỉ khi IT chuẩn bị máy; không gửi thì là POS. */
  device_kind?: "POS" | "EXIT_READER";
  /** Bắt buộc với EXIT_READER; thiếu thì lỗi VEHICLE_REQUIRED kèm `vehicles` (ReaderVehicleOption[]). */
  vehicle_plate?: string;
}

/** Một xe trong lỗi VEHICLE_REQUIRED. */
export interface ReaderVehicleOption {
  plate: string;
  has_exit_reader: boolean;
}

/** Token cho máy đã bị thu hồi: chỉ gọi được POST /pos/events/sync, không lưu lại. */
export interface PosSyncToken {
  sync_token: string;
  expires_in: number;
  revoked_at: string | null;
}

/** Máy vừa được IT chuẩn bị: chưa có chứng chỉ. */
export interface PosDeviceInfo {
  id: string;
  name: string;
  kind: DeviceKind;
  company_name: string;
  /** Chỉ có ở máy đầu đọc vừa chuẩn bị. */
  vehicle_plate?: string | null;
}

export interface PosDevice extends PosDeviceInfo {
  certificate: string;
}

export interface EnrollmentPending {
  device_status: "PENDING";
  enrollment_id: string;
  /** 6 ký tự rút từ khóa công khai, hiện trên màn A6. */
  pairing_code: string;
  user_name: string;
  expires_at: string;
  poll_after_seconds: number;
}

/** Ba kết quả của đăng nhập trên máy nghiệp vụ. Máy bị từ chối là lỗi 403 DEVICE_REJECTED. */
export type PosLoginResult =
  | (TokenResponse & {
      device_status: "ACTIVE";
      device: PosDevice;
      /** Base64. Giữ trong secure-store, không đưa vào SQLite. */
      hmac_key: string;
      /** Base64. Giữ trong secure-store để băm CCCD 12 số chống dò ngược. */
      cccd_hash_key: string;
      /** Sự kiện cuối server đã nhận từ máy; null khi máy chưa gửi gì. Máy mất dữ liệu cục bộ thì đếm tiếp từ đây. */
      event_chain: { last_seq: number; last_hmac: string } | null;
    })
  | EnrollmentPending
  /** IT vừa chuẩn bị xong máy: không có token, app tự về màn đăng nhập. */
  | { device_status: "PREPARED"; device: PosDeviceInfo };

export interface ShiftAssignment {
  id: string;
  route: RouteRef;
  fare_mode: FareMode;
  vehicle_plate: string;
  has_exit_reader: boolean;
  duty: "DRIVER" | "ATTENDANT" | null;
  start_at: string;
  end_at: string;
  /** null khi chưa có lịch chạy (mốc 1). */
  planned_trip_count: number | null;
}

export interface OpenShiftRequest {
  assignment_id: string;
  /** Giờ máy lúc gửi, mili giây UTC; server trừ ra độ lệch. */
  device_time: number;
}

export interface PosShift {
  id: string;
  assignment: ShiftAssignment;
  opened_at: string;
  /** Giờ server trừ giờ máy. Cộng vào giờ máy để ra giờ server. */
  clock_offset_ms: number;
  status: "OPEN" | "CLOSED";
}

export interface CurrentShift {
  shift: PosShift | null;
  open_trip: { id: string; direction: Direction; started_at: string } | null;
}

// ---------- Dữ liệu tải xuống ----------
export interface BlacklistEntry {
  target_type: "CARD" | "USER" | "DEVICE" | "CHILD_PASS";
  /** CARD: mã đọc từ chip; loại khác: UUID. */
  match_key: string;
  reason: string;
  child_qr_version: number | null;
}

export interface ReferenceRoute {
  id: string;
  ref: string;
  name: string;
  fare_mode: FareMode;
  exit_methods: ExitMethod[];
  ticket_price: number;
  /** Giá vé lẻ theo chiều chạy; server cũ không gửi thì dùng `ticket_price`. */
  ticket_price_by_direction?: Record<Direction, number>;
  stops: Array<{ direction: Direction; seq: number; stop_id: string; name: string; lat: number; lng: number }>;
}

export interface ReferenceData {
  /** `full = false`: chỉ gồm phần đổi từ phiên bản máy gửi lên. */
  BLACKLIST: { full: boolean; upserts: BlacklistEntry[]; removals: Array<Pick<BlacklistEntry, "target_type" | "match_key">> };
  REVOKED_CERTS: Array<{ device_id: string; revoked_at: string }>;
  SERVER_KEYS: Array<{ key_id: string; public_key: string; valid_to: string | null }>;
  /** Giá trị là chuỗi, đọc theo khóa như `FarePolicies`. */
  POLICY: Record<string, string>;
  ROUTE: ReferenceRoute;
  PLANNED_TRIPS: Array<{ id: string; direction: Direction; departure_at: string; arrival_at: string | null }>;
}
export type ReferenceKind = keyof ReferenceData;

export type ReferenceItem = {
  [K in ReferenceKind]: { kind: K; version: number; data: ReferenceData[K] };
}[ReferenceKind];

export interface ReferenceQuery {
  /** Ca được phân; tải được trước khi mở ca. Bỏ trống = ca đang mở. */
  assignment_id?: string;
  /** Phiên bản từng loại máy đang có, gửi thành `known=BLACKLIST:12,ROUTE:3`. */
  known?: Partial<Record<ReferenceKind, number>>;
}

export interface ReferenceResponse {
  server_time: string;
  /** Loại không đổi thì không có trong danh sách. */
  items: ReferenceItem[];
}

// ---------- Sự kiện ----------
export type ManualReason = "UNDER_AGE" | "ELDERLY_VNEID" | "CCCD_UNREADABLE" | "VEHICLE_TRANSFER" | "OTHER";

export type ScanSubject =
  | { method: "QR"; qr: string }
  | { method: "CHILD_QR"; qr: string }
  | { method: "NFC"; card_uid: string }
  | { method: "CCCD"; cccd_hash: string; birth_year: number; birth_month?: number; birth_day?: number }
  | { method: "CASH"; receipt_no: string; cash_amount: number }
  | { method: "MANUAL_FREE"; manual_reason: ManualReason; note?: string }
  | { method: "COMPANION"; companion_of_id: string };

interface PosEventBase {
  /** UUIDv7 do POS sinh; gửi lại phải giữ nguyên. */
  event_id: string;
  seq: number;
  shift_id: string;
  trip_id: string;
  /** Mili giây UTC theo đồng hồ máy, chưa chỉnh lệch. */
  occurred_at: number;
}

export type ScanEvent = PosEventBase & {
  kind: "SCAN";
  tap: "ON";
  lat: number | null;
  lng: number | null;
  stop_seq: number | null;
  stop_source: "GPS" | "MANUAL" | null;
  mode: "ONLINE" | "OFFLINE" | "PENDING";
  /** Màu POS đã hiện; null khi đang hỏi server. */
  pos_result: ScanColor | null;
} & ScanSubject;

export type PosEvent =
  | ScanEvent
  | (PosEventBase & { kind: "TRIP_START"; direction: Direction })
  | (PosEventBase & { kind: "TRIP_END"; incident: boolean; auto_closed: boolean });

/**
 * Bao thư gửi server. `payload` là chuỗi JSON của `PosEvent`, gửi đúng chuỗi đã ký:
 * hmac = HMAC-SHA256(khóa máy, prev_hmac + payload UTF-8). Mã base64.
 */
export interface SignedEvent {
  payload: string;
  /** null với sự kiện đầu tiên của máy. */
  prev_hmac: string | null;
  hmac: string;
}

export type ScanColor = "GREEN" | "RED" | "YELLOW";

export type ScanCode =
  | "OK"
  | "ALREADY_SCANNED"
  | "INSUFFICIENT_BALANCE"
  | "IN_DEBT"
  | "BLOCKED"
  | "UNKNOWN_CARD"
  | "QR_INVALID"
  | "QR_EXPIRED"
  | "DEVICE_CERT_REVOKED"
  | "AGE_NOT_ELIGIBLE"
  | "CHILD_QR_INVALID"
  | "CHILD_QR_EXPIRED"
  | "CHILD_QR_LOCKED"
  | "CHILD_QR_DISABLED"
  | "CHILD_DAILY_LIMIT"
  | "COMPANION_LIMIT_EXCEEDED"
  | "PARENT_SCAN_NOT_FOUND";

/** Đỏ là kết quả nghiệp vụ nên vẫn là HTTP 200, không tính là lỗi của cầu dao. */
export interface ScanResult {
  event_id: string;
  result: ScanColor;
  code: ScanCode;
  method: ScanMethod;
  fare_charged: number | null;
  fare_rule_applied: string | null;
  /** Tuyến theo số trạm: số đã thu là mức tối đa, xuống sớm được hoàn. */
  is_max_fare: boolean;
  exit_methods: ExitMethod[];
  /** Có khi `code = ALREADY_SCANNED`. */
  previous_scanned_at: string | null;
}

export interface SyncResponse {
  /** Có đủ mọi sự kiện đã gửi. Vắng mặt = chưa nhận, phải gửi lại. */
  acks: Array<{ event_id: string; status: "ACCEPTED" | "DUPLICATE" | "REJECTED"; scan: ScanResult | null; reject_code: string | null }>;
}

export interface CloseShiftRequest {
  /** Số thứ tự sự kiện cuối của máy, để server biết có thiếu lượt không. */
  last_seq: number;
  /** Khác 0 thì server từ chối (SHIFT_EVENTS_PENDING). */
  pending_count: number;
}

/** Kết quả trả về POS khi chính tiếp viên kết ca. Phiếu in ra và API chờ nộp tiền của Web Admin không chứa số tiền và số vé lẻ. */
export interface ShiftSummary {
  shift_id: string;
  /** Mã trên phiếu kết ca. Phiếu không in số tiền và số vé lẻ. */
  slip_code: string;
  user_name: string;
  route: RouteRef;
  vehicle_plate: string;
  opened_at: string;
  closed_at: string;
  cash_to_hand_in: number;
  counts: Partial<Record<ScanMethod, number>>;
  trip_count: number;
}
