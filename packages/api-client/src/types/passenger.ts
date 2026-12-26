import type { DeviceProof, Direction, ExitMethod, FareMode, OtpProof, RouteRef, ScanMethod } from "./common";

export interface RouteSummary extends RouteRef {
  company_name: string | null;
  fare_mode: FareMode;
  fare_group_id?: string | null;
  /** Giá niêm yết hôm nay; tuyến theo số trạm là bậc cao nhất, cũng là mức tối thiểu khi lên. */
  listed_fare: number;
}

export interface Stop {
  id: string;
  seq: number;
  name: string;
  lat: number;
  lng: number;
}

export interface RouteDetail extends RouteSummary {
  exit_methods: ExitMethod[];
  directions: Array<{ direction: Direction; from: string; to: string; stops: Stop[]; listed_fare?: number }>;
}

export interface PassengerProfile {
  user_id: string;
  full_name: string | null;
  phone_masked: string;
  ekyc_verified: boolean;
  ekyc_status?: "NONE" | "AUTO_APPROVED" | "PENDING_REVIEW" | "APPROVED" | "REVOKED";
  ekyc_revoked_reason?: string | null;
  status: "PENDING" | "ACTIVE" | "LOCKED" | "DELETED";
  /** Ngày kích hoạt tài khoản. */
  created_at: string;
  birth_year: number | null;
  /** Điện thoại đang đăng ký tạo mã QR; null khi chưa đăng ký. */
  device: { name: string | null; enrolled_at: string; last_used_at: string | null } | null;
  unread_notifications: number;
  /** Ưu đãi đang còn hiệu lực; null = không có. */
  concession: {
    kind: "STUDENT" | "ELDERLY";
    /** null với ưu đãi có từ trước khi hệ thống lưu ngày. */
    since: string | null;
    /** null = không thời hạn (người cao tuổi). */
    until: string | null;
    school: string | null;
    school_year: string | null;
  } | null;
  concession_rules: { student_percent: number; elderly_min_age: number; elderly_fare: number };
}

export interface PassengerHome {
  full_name: string | null;
  balance: number;
  /** null = không nợ. `latest` là lượt gần nhất gây nợ (J2). */
  debt: {
    amount: number;
    latest: { scan_id: string; route: RouteRef; scanned_at: string } | null;
  } | null;
  /** null = đủ tiền cho các tuyến hay đi (J1). */
  low_balance: { route: RouteRef; required: number } | null;
  frequent_routes: RouteRef[];
  /** Tiền vé đã trừ hôm nay. */
  today_spent: number;
  /** Trần giá hôm nay; null khi trần tắt hoặc hôm nay chưa đi lượt nào tính vào trần. */
  daily_cap: number | null;
  /** Ưu đãi đang áp (H2); null = không có. */
  concession_label: string | null;
}

export interface RegisterDeviceRequest extends DeviceProof {
  device_label: string;
  /** Bắt buộc khi tài khoản đang dùng trên máy khác (lỗi DEVICE_CHANGE_REQUIRED). */
  change?: OtpProof;
}

export interface PassengerDevice {
  device_id: string;
  /** Chứng chỉ do server ký, đặt nguyên văn vào QR. Base64. */
  certificate: string;
  certificate_expires_at: string;
  /** Giờ server, để app nhắc khi đồng hồ điện thoại lệch. */
  server_time: string;
  qr_refresh_seconds: number;
}

export type Gateway = "MOMO" | "VNPAY" | "VIETQR";

export interface TopupOptions {
  min_amount: number;
  suggested_amounts: number[];
  gateways: Gateway[];
}

export interface CreateTopupOrderRequest {
  amount: number;
  gateway: Gateway;
  /** Nạp vào ví chủ của thẻ mình quản lý hộ; bỏ trống thì nạp ví của mình. */
  card_id?: string;
}

/** Thông tin chuyển khoản, chỉ có ở lệnh VIETQR đang chờ. */
export interface TopupTransfer {
  qr_payload: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  content: string;
}

export interface TopupOrder {
  id: string;
  code: string;
  amount: number;
  gateway: Gateway;
  status: "PENDING" | "SUCCEEDED" | "FAILED";
  created_at: string;
  settled_at: string | null;
  transfer?: TopupTransfer;
}

/** Mốc 1; mốc 2–3 thêm loại khác, nên màn phải có cách hiện cho loại lạ. */
export type WalletTransactionType =
  | "TOPUP"
  | "CASH_TOPUP"
  | "FARE"
  | "FARE_ADJUST_REFUND"
  | "FARE_ADJUST_CHARGE"
  | "DEBT"
  | "DEBT_REPAY"
  | "PASS_PURCHASE"
  | "PASS_REFUND"
  | "COMPLAINT_REFUND";

export interface WalletTransaction {
  id: string;
  type: WalletTransactionType;
  /** Âm = trừ. DEBT là số nợ phát sinh, không đổi số dư. */
  amount: number;
  /** Số dư ví sau khi áp dụng bút toán này. */
  balance_after?: number;
  created_at: string;
  scan_log_id?: string | null;
  scan: { id: string; route: RouteRef; scanned_at: string } | null;
  gateway: Gateway | null;
}

export type TripFareStatus = "CHARGED" | "PENDING" | "DEBT" | "DEBT_PAID" | "FREE";

export interface PassengerTrip {
  /** Mã lượt lên (`ScanLogs.id`). */
  id: string;
  route: RouteRef;
  method: ScanMethod;
  boarded_at: string;
  board_stop: { seq: number; name: string } | null;
  status: TripFareStatus;
  /** null khi `status = PENDING`. */
  fare_charged: number | null;
  /** Bước quyết định giá, vd BASE, AGE_FREE, PASS, TRANSFER. */
  fare_rule_applied: string | null;
}

export interface PassengerTripDetail extends PassengerTrip {
  direction: Direction;
  vehicle_plate: string | null;
  /** Các dòng ở mục "Cách tính tiền", theo thứ tự hiện. */
  fare_lines: Array<{ label: string; amount: number }>;
}
