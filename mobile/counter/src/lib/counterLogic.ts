import { ApiError, type CounterLookupReason, uuid7 } from "@ticketbus/api-client";

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === "function") {
    cryptoObj.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < n; i += 1) {
    out[i] = Math.floor(Math.random() * 256);
  }
  return out;
}

export const LOOKUP_REASON_LABELS: Record<CounterLookupReason, string> = {
  TOPUP: "Nạp tiền",
  CARD_ISSUE_REPLACE: "Làm thẻ mới",
  REPORT_LOST: "Báo mất thẻ",
  CARD_RETURN: "Trả thẻ",
  CONCESSION: "Hồ sơ ưu đãi",
  COMPLAINT: "Khiếu nại",
};

export const LOOKUP_REASON_SUBTITLES: Record<CounterLookupReason, string> = {
  TOPUP: "Cộng tiền mặt vào ví",
  CARD_ISSUE_REPLACE: "Thu cọc, gắn thẻ vào tài khoản",
  REPORT_LOST: "Khóa thẻ, cần mã OTP",
  CARD_RETURN: "Hoàn cọc và số dư, chỉ chủ thẻ",
  CONCESSION: "HSSV, người cao tuổi",
  COMPLAINT: "Xem lịch sử chuyến, gửi Trung tâm",
};

export const COMPLAINT_REASON_LABELS = {
  DOUBLE_CHARGE: "Bị trừ tiền hai lần",
  WRONG_FARE: "Tính sai giá vé",
  NO_EXIT_REFUND: "Chưa được hoàn chênh xuống xe",
  NOT_MY_TRIP: "Không phải chuyến đi của khách",
  OTHER: "Lý do khác",
} as const;

export const COUNTER_ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Tên đăng nhập hoặc mật khẩu không đúng.",
  ACCOUNT_NOT_ACTIVE: "Tài khoản đang bị khóa hoặc chưa kích hoạt.",
  DEVICE_PROOF_INVALID: "Xác thực thiết bị không hợp lệ. Vui lòng thử lại.",
  DEVICE_NOT_ACTIVE: "Máy quầy chưa được IT đơn vị duyệt.",
  DEVICE_REVOKED: "Máy quầy đã bị thu hồi. Liên hệ IT đơn vị.",
  DEVICE_REJECTED: "Máy quầy không được duyệt.",
  DEVICE_KIND_MISMATCH: "Thiết bị này không được đăng ký làm máy quầy.",
  COMPANY_MISMATCH: "Tài khoản không thuộc đơn vị của máy quầy này.",
  CLIENT_ROLE_MISMATCH: "Chỉ thu ngân hoặc IT đơn vị được đăng nhập App Quầy.",
  COMPANY_NOT_ACTIVE: "Đơn vị vận tải hiện không ở trạng thái hoạt động.",
  NO_SHIFT_TODAY: "Bạn chưa có phân ca thu ngân trong ngày hôm nay.",
  NO_ASSIGNMENT_TODAY: "Bạn chưa có phân ca thu ngân trong ngày hôm nay.",
  SHIFT_ALREADY_OPEN: "Bạn đã có ca đang mở trên hệ thống.",
  SHIFT_NOT_OPEN: "Chưa mở ca quầy trên máy này. Vui lòng mở ca trước.",
  SHIFT_NOT_CLOSED: "Ca này không ở trạng thái chờ bàn giao.",
  SELF_RECEIVE_FORBIDDEN: "Người nhận tiền phải khác người nộp tiền.",
  SELF_ACTION_FORBIDDEN: "Không được thao tác trên ví hoặc thẻ của chính mình.",
  REASON_REQUIRED: "Bắt buộc chọn lý do phục vụ.",
  OTP_REQUIRED: "Cần xác nhận mã OTP của khách hàng trước.",
  OTP_INVALID: "Mã OTP không đúng.",
  INVALID_OTP: "Mã OTP không đúng.",
  OTP_USED: "Mã OTP này đã được sử dụng. Vui lòng gửi mã mới.",
  OTP_EXPIRED: "Mã OTP đã hết hạn. Vui lòng gửi lại mã mới.",
  OTP_MAX_ATTEMPTS: "Nhập sai OTP quá số lần cho phép. Gửi mã mới.",
  OTP_RATE_LIMITED: "Gửi OTP quá nhanh. Vui lòng chờ ít phút.",
  IDEMPOTENCY_KEY_REQUIRED: "Thiếu mã chống trùng giao dịch.",
  MINIMUM_AMOUNT: "Số tiền nạp thấp hơn mức tối thiểu cho phép.",
  CARD_UID_EXISTS: "Mã thẻ NFC này đã được gắn cho tài khoản khác.",
  CARD_NOT_ACTIVE: "Thẻ không ở trạng thái đang hoạt động.",
  CARD_NOT_LOCKED: "Chỉ làm lại thẻ mới khi thẻ cũ đã báo mất (đang khóa).",
  CARD_ALREADY_REISSUED: "Mỗi thẻ báo mất chỉ được làm lại một lần.",
  CONSENT_REQUIRED: "Khách hàng phải đồng ý phương án hoàn tiền trước khi trả thẻ.",
  MANAGED_CARD_RETURN_FORBIDDEN: "Thẻ quản lý hộ chỉ chủ thẻ trực tiếp trả được.",
  INSUFFICIENT_SHIFT_CASH: "Quỹ ca không đủ hoàn tiền cọc thẻ; chưa nhận lại thẻ.",
  RETURN_PREVIEW_CHANGED: "Số tiền chi hoặc giữ lại trong ví đã thay đổi. Vui lòng xác nhận lại với khách.",
  APPLICATION_PENDING: "Khách đang có một hồ sơ HSSV chờ duyệt.",
  CCCD_ALREADY_USED: "Số CCCD này đã gắn cho một tài khoản khác.",
  AGE_NOT_ELIGIBLE: "Chưa đủ tuổi hưởng ưu đãi người cao tuổi.",
  SCAN_NOT_FOUND: "Không tìm thấy lượt đi hợp lệ của khách.",
  COMPLAINT_WINDOW_EXPIRED: "Chỉ khiếu nại được lượt đi trong vòng 30 ngày.",
  COMPLAINT_ALREADY_OPEN: "Lượt đi đã có khiếu nại đang chờ xử lý.",
  NOT_FOUND: "Không tìm thấy dữ liệu yêu cầu.",
  FORBIDDEN: "Bạn không có quyền thực hiện thao tác này.",
  VALIDATION_ERROR: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
  NETWORK_ERROR: "Mất kết nối mạng. Không nhận tiền lúc này.",
  TIMEOUT_ERROR: "Hết thời gian chờ phản hồi từ server.",
};

export function formatCounterError(err: unknown): string {
  if (err instanceof ApiError) {
    const code = err.problem.code;
    if (code && COUNTER_ERROR_MESSAGES[code]) {
      return err.problem.detail || COUNTER_ERROR_MESSAGES[code];
    }
    return err.problem.detail || err.problem.title || "Đã có lỗi xảy ra.";
  }
  if (err instanceof Error && err.message) return err.message;
  return "Không kết nối được server. Vui lòng thử lại.";
}

export function isAmbiguousNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.problem.code === "TIMEOUT_ERROR" || err.problem.code === "NETWORK_ERROR" || err.problem.status === 0;
  }
  return false;
}

/** Mọi thao tác dính tới tiền đều khóa khi mất mạng hoặc chưa mở ca hoặc đang gửi. */
export function isMoneyActionEnabled(online: boolean, hasOpenShift: boolean, busy = false): boolean {
  return online && hasOpenShift && !busy;
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}

export function formatTimeVn(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function formatDateTimeVn(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString("vi-VN")} ${d.toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })}`;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "";
  const clean = phone.replace(/\s+/g, "");
  if (clean.length < 7) return clean;
  return `${clean.slice(0, 2)}xx xxx ${clean.slice(-3)}`;
}

/**
 * Giữ MỘT Idempotency-Key cho cùng một ý định thao tác tiền.
 * - Gửi lại do mất mạng/timeout giữ nguyên khóa.
 * - Đổi nội dung (payloadSignature khác) sinh khóa mới.
 * - Hoàn tất hoặc lỗi nghiệp vụ dứt điểm thì gọi clear() để thao tác kế tiếp sinh khóa mới.
 */
export class IdempotencyTracker {
  private currentSig: string | null = null;
  private currentKey: string | null = null;

  constructor(private readonly makeKey: () => string = () => uuid7(randomBytes)) {}

  getOrCreate(payloadSignature: string): string {
    if (this.currentSig === payloadSignature && this.currentKey) {
      return this.currentKey;
    }
    this.currentSig = payloadSignature;
    this.currentKey = this.makeKey();
    return this.currentKey;
  }

  peek(): string | null {
    return this.currentKey;
  }

  clear(): void {
    this.currentSig = null;
    this.currentKey = null;
  }
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 9 && digits.length <= 11;
}

export function appendKeypad(current: string, key: string, maxLen = 12): string {
  if (key === "Xóa" || key === "BACK") return current.slice(0, -1);
  if (current.length + key.length > maxLen) return current;
  const next = current === "0" && key !== "000" ? key : `${current}${key}`;
  return next.replace(/^0+(?=\d)/, "");
}

export function parseVndInput(raw: string): number {
  const digits = raw.replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}
