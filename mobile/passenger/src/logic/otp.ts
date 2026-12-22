export const OTP_LENGTH = 6;
/** Khoảng chờ giữa hai lần gửi mã, chỉ để giao diện không bị bấm liên tục. */
export const RESEND_COOLDOWN_SEC = 60;

/** Giữ chữ số, để dán "123 456" hay "Mã: 123456" vẫn đúng. */
export const sanitizeOtp = (text: string) => text.replace(/\D/g, "").slice(0, OTP_LENGTH);

export function secondsUntil(since: number, durationSec: number, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((since + durationSec * 1000 - now) / 1000));
}

export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const MESSAGES: Record<string, string> = {
  OTP_WRONG: "Mã không đúng. Kiểm tra lại rồi nhập lại.",
  OTP_EXPIRED: "Mã đã hết hạn. Hãy gửi lại mã mới.",
  OTP_MAX_ATTEMPTS: "Bạn đã nhập sai quá số lần. Hãy gửi lại mã mới.",
  OTP_USED: "Mã này đã dùng rồi. Hãy gửi lại mã mới.",
  OTP_INVALID: "Mã không còn hiệu lực. Hãy gửi lại mã mới.",
  RATE_LIMITED: "Bạn thao tác quá nhanh. Chờ một lát rồi thử lại.",
};

export const otpErrorMessage = (code: string | undefined, fallback: string) => (code && MESSAGES[code]) || fallback;

/** Mã cũ không dùng được nữa: cho gửi lại ngay. */
export const needsNewCode = (code: string | undefined) =>
  code === "OTP_EXPIRED" || code === "OTP_MAX_ATTEMPTS" || code === "OTP_USED" || code === "OTP_INVALID";
