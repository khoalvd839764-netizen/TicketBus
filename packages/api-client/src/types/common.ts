/** Quy ước chung: docs/06-api/README.md. Tiền là số nguyên (đồng), thời gian là ISO 8601 có múi giờ. */

export type ClientKind = "passenger" | "pos" | "counter" | "staff" | "admin";
export type Role = "PASSENGER" | "CREW" | "CASHIER" | "MANAGER" | "IT" | "ADMIN";
export type RoleScope = "COMPANY" | "CENTER_OPS" | "CENTER_CARE";
export type Direction = "OUT" | "BACK";
export type FareMode = "FLAT" | "STOP_COUNT";
export type ExitMethod = "APP" | "READER";
export type DeviceKind = "PASSENGER_PHONE" | "POS" | "EXIT_READER" | "COUNTER" | "STAFF_PHONE";
export type DeviceStatus = "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "REVOKED";
export type ScanMethod = "QR" | "NFC" | "CCCD" | "CASH" | "MANUAL_FREE" | "APP_GPS" | "COMPANION" | "CHILD_QR";

export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
  /** Trường mở rộng (RFC 9457): lý do từ chối máy (DEVICE_REJECTED), hai đơn vị (COMPANY_MISMATCH). */
  reason?: string;
  device_company_name?: string;
  user_company_name?: string;
}

export interface Page<T> {
  items: T[];
  /** null = hết dữ liệu. */
  next_cursor: string | null;
}

export interface PageQuery {
  cursor?: string;
  limit?: number;
}

export interface RoleGrant {
  role: Role;
  /** Chỉ có với MANAGER. */
  scope: RoleScope | null;
}

export interface CompanyRef {
  id: string;
  name: string;
}

export interface RouteRef {
  id: string;
  ref: string;
  name: string;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  env: string;
  db: "ok" | "error";
}

export interface SessionInfo {
  session_id: string;
  user_id: string;
  full_name: string | null;
  phone_masked: string;
  roles: RoleGrant[];
  company_id: string | null;
  client: ClientKind;
  device_label: string | null;
  last_seen_at: string;
  expires_at: string;
  multi_device?: boolean;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  session: SessionInfo;
}

export interface OtpChallenge {
  challenge_id: string;
  expires_in: number;
  /** Chỉ có ở môi trường dev, vì bản demo không gửi SMS. */
  dev_otp?: string;
}

export type OtpRequestResponse = OtpChallenge;

export interface AdminOtpRequired {
  otp_required: true;
  challenge_id: string;
  expires_in: number;
  dev_otp?: string;
}

export interface TrustedBrowsersCount {
  count: number;
}

export interface ForgetTrustedBrowsersResponse {
  status: string;
  revoked_count: number;
}

export interface OtpProof {
  challenge_id: string;
  code: string;
}

/** Máy chứng minh giữ khóa riêng: ký `nonce` nhận từ API challenge. Khóa, chữ ký là base64. */
export interface DeviceProof {
  public_key: string;
  challenge_id: string;
  signature: string;
}

export interface DeviceChallenge {
  challenge_id: string;
  nonce: string;
  expires_in: number;
}
