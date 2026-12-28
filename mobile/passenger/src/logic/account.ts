import type { PassengerPass, PassengerProfile } from "@ticketbus/api-client";
import { formatMoney } from "../features/home/money";

const DAY_MS = 24 * 3600_000;
const vnDay = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

/** "2027-09-30" hoặc mốc giờ ISO thành "30/09/2027" theo giờ Việt Nam. */
export function dateLabel(value: string): string {
  const day = value.length === 10 ? value : vnDay(Date.parse(value));
  return day.split("-").reverse().join("/");
}

/** Số ngày từ hôm nay tới `until`; 0 = hết hạn trong hôm nay; không trả số âm (BUG-068). */
export function daysLeft(until: string, now: number): number {
  const day = until.length === 10 ? until : vnDay(Date.parse(until));
  return Math.max(0, Math.round((Date.parse(day) - Date.parse(vnDay(now))) / DAY_MS));
}

export function isExpiredDate(until: string, now: number): boolean {
  const day = until.length === 10 ? until : vnDay(Date.parse(until));
  return Date.parse(day) < Date.parse(vnDay(now));
}

/** Cảnh báo ưu đãi sắp hết hạn (<= 30 ngày) hoặc đã hết hạn (BUG-068). */
export function concessionExpiryNotice(until: string | null, now: number): string | null {
  if (!until) return null;
  if (isExpiredDate(until, now)) return `Ưu đãi đã hết hạn từ ${dateLabel(until)}. Nộp lại hồ sơ để tiếp tục được giảm giá.`;
  const left = daysLeft(until, now);
  if (left <= 30) return `Ưu đãi sắp hết hạn (còn ${left} ngày, đến ${dateLabel(until)}).`;
  return null;
}

export type ConcessionKind = "STUDENT" | "ELDERLY";

export const concessionName = (kind: ConcessionKind) => (kind === "STUDENT" ? "Học sinh, sinh viên" : "Người cao tuổi");

export function concessionBenefit(kind: ConcessionKind, rules: PassengerProfile["concession_rules"]): string {
  if (kind === "STUDENT") return `Giảm ${rules.student_percent}% giá vé lượt`;
  return rules.elderly_fare === 0 ? "Miễn vé" : `Đồng giá ${formatMoney(rules.elderly_fare)} mỗi lượt`;
}

/** Ghi chú hạn của ưu đãi, dùng ở Trang chủ và Tài khoản. */
export const concessionTerm = (until: string | null) => (until ? `đến ${dateLabel(until)}` : "không thời hạn");

/** Vé đang chạy được ưu tiên hơn vé chưa dùng. */
export function currentPass(passes: PassengerPass[]): PassengerPass | undefined {
  return passes.find((p) => p.status === "ACTIVE") ?? passes.find((p) => p.status === "NOT_ACTIVATED");
}

const PASS_NAME: Record<PassengerPass["kind"], string> = {
  DAY: "Vé ngày",
  WEEK: "Vé tuần",
  MONTH_ROUTE: "Vé tháng",
  MONTH_ALL: "Vé tháng liên tuyến",
};

export function passSummary(pass: PassengerPass, routeRef: string | undefined, now: number) {
  const title = routeRef ? `${PASS_NAME[pass.kind]} tuyến ${routeRef}` : PASS_NAME[pass.kind];
  if (pass.status !== "ACTIVE" || !pass.valid_until) {
    return { title, note: `Chưa dùng, kích hoạt trước ${dateLabel(pass.activate_before)}` };
  }
  if (isExpiredDate(pass.valid_until, now)) {
    return { title, note: "Đã hết hạn" };
  }
  const left = daysLeft(pass.valid_until, now);
  return { title, note: left > 0 ? `Còn ${left} ngày` : "Hết hạn trong hôm nay" };
}

const ACCOUNT_STATUS: Record<PassengerProfile["status"], string> = {
  ACTIVE: "Đang hoạt động",
  PENDING: "Chờ kích hoạt",
  LOCKED: "Đang bị khóa",
  DELETED: "Đã xóa",
};

export const accountStatusLabel = (status: PassengerProfile["status"]) => ACCOUNT_STATUS[status] ?? status;

/** Trạng thái xác thực danh tính để hiện ở Tài khoản. */
export function ekycStatusLabel(p: Pick<PassengerProfile, "ekyc_verified" | "ekyc_status">): string {
  if (p.ekyc_status === "PENDING_REVIEW") return "Chờ duyệt";
  if (p.ekyc_status === "REVOKED") return "Bị thu hồi";
  return p.ekyc_verified ? "Đã xác thực" : "Chưa xác thực";
}

type EkycState = Pick<PassengerProfile, "ekyc_verified" | "ekyc_status" | "ekyc_revoked_reason">;

/** Cảnh báo ở Trang chủ khi Trung tâm thu hồi hoặc yêu cầu bổ sung hồ sơ danh tính. */
export function ekycAlert(p: EkycState): { title: string; message: string } | null {
  if (p.ekyc_status !== "REVOKED") return null;
  const reason = p.ekyc_revoked_reason?.trim().replace(/[.\s]+$/, "");
  return { title: "Cần xác minh lại danh tính", message: `${reason ? `${reason}. ` : ""}Chạm để bổ sung.` };
}

/** Phần đầu màn Xác minh danh tính. `open` = hiện luôn biểu mẫu, không cần bấm sửa. */
export function ekycIntro(p: EkycState): { title: string; message: string; open: boolean } {
  if (p.ekyc_status === "REVOKED")
    return {
      title: "Cần xác minh lại",
      message: `${p.ekyc_revoked_reason ? `Lý do: ${p.ekyc_revoked_reason}. ` : ""}Quét lại QR, chụp lại ảnh rồi gửi. Trung tâm sẽ duyệt lại.`,
      open: true,
    };
  if (p.ekyc_status === "PENDING_REVIEW")
    return { title: "Đang chờ duyệt", message: "Trung tâm đang đối chiếu hồ sơ. Gửi nhầm thì sửa được, bản mới thay bản cũ.", open: false };
  if (p.ekyc_verified)
    return { title: "Đã xác thực", message: "Thông tin thay đổi hoặc đổi CCCD thì gửi lại, có thể phải chờ duyệt lại.", open: false };
  return { title: "Chưa xác thực", message: "Quét QR trên CCCD để tự điền, chụp ảnh rồi gửi.", open: true };
}

/** Đã định danh CCCD thì khóa sửa họ tên hiển thị (BUG-056). */
export function isNameLockedByEkyc(p: Pick<PassengerProfile, "ekyc_verified" | "ekyc_status">): boolean {
  return Boolean(p.ekyc_verified || p.ekyc_status === "APPROVED" || p.ekyc_status === "AUTO_APPROVED");
}

export function validateDisplayName(raw: string): string | null {
  const name = raw.trim();
  if (!name) return "Vui lòng nhập họ tên.";
  if (name.length < 2) return "Họ tên phải có ít nhất 2 ký tự.";
  if (name.length > 100) return "Họ tên tối đa 100 ký tự.";
  return null;
}

export function displayNameError(code: string | undefined, fallback: string): string {
  if (code === "NAME_LOCKED_BY_EKYC") {
    return "Hồ sơ đã định danh CCCD nên không thể đổi sang tên khác với tên trên giấy tờ.";
  }
  return fallback;
}
