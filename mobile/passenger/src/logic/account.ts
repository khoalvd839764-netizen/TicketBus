import type { PassengerPass, PassengerProfile } from "@ticketbus/api-client";
import { formatMoney } from "../features/home/money";

const DAY_MS = 24 * 3600_000;
const vnDay = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

/** "2027-09-30" hoặc mốc giờ ISO thành "30/09/2027" theo giờ Việt Nam. */
export function dateLabel(value: string): string {
  const day = value.length === 10 ? value : vnDay(Date.parse(value));
  return day.split("-").reverse().join("/");
}

/** Số ngày từ hôm nay tới `until`; 0 = hết hạn trong hôm nay. */
export function daysLeft(until: string, now: number): number {
  const day = until.length === 10 ? until : vnDay(Date.parse(until));
  return Math.round((Date.parse(day) - Date.parse(vnDay(now))) / DAY_MS);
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
