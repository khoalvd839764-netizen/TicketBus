/**
 * Ngày giờ theo giờ Việt Nam (UTC+7, không đổi giờ mùa), không phụ thuộc múi giờ của máy.
 * Ngày lịch dùng chuỗi YYYY-MM-DD.
 */
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, "0");

function shifted(ms: number): Date {
  return new Date(ms + VN_OFFSET_MS);
}

function isoOfUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function vnDate(at: number | string | Date = Date.now()): string {
  return isoOfUtc(shifted(new Date(at).getTime()));
}

export function vnTime(at: string | number | null | undefined): string {
  if (at === null || at === undefined || at === "") return "";
  const ms = new Date(at).getTime();
  if (Number.isNaN(ms)) return "";
  const d = shifted(ms);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && isoOfUtc(d) === value;
}

export function addDays(iso: string, days: number): string {
  return isoOfUtc(new Date(new Date(`${iso}T00:00:00Z`).getTime() + days * DAY_MS));
}

/** 0 = thứ Hai … 6 = Chủ nhật. */
export function weekdayIndex(iso: string): number {
  return (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function weekStartOf(iso: string): string {
  return addDays(iso, -weekdayIndex(iso));
}

export const WEEKDAY_SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
const WEEKDAY_LONG = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"] as const;

/** 30/12 */
export function dayMonth(isoOrDateTime: string): string {
  const iso = isoOrDateTime.length > 10 ? vnDate(isoOrDateTime) : isoOrDateTime;
  const [, m, d] = iso.split("-");
  return d && m ? `${d}/${m}` : isoOrDateTime;
}

/** 30/12/2026 */
export function dayMonthYear(iso: string): string {
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

/** Thứ Ba, 22/12 */
export function longDay(iso: string): string {
  return `${WEEKDAY_LONG[weekdayIndex(iso)]}, ${dayMonth(iso)}`;
}

/** Tuần 21 đến 27/12 */
export function weekTitle(weekStart: string): string {
  const end = addDays(weekStart, 6);
  const sameMonth = weekStart.slice(0, 7) === end.slice(0, 7);
  return `Tuần ${sameMonth ? Number(weekStart.slice(8)) : dayMonth(weekStart)} đến ${dayMonth(end)}`;
}

export function monthOf(iso: string): string {
  return iso.slice(0, 7);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** Tháng 12/2026 */
export function monthTitle(month: string): string {
  const [y, m] = month.split("-");
  return `Tháng ${Number(m)}/${y}`;
}

/** Lưới lịch một tháng, tuần bắt đầu thứ Hai; ô ngoài tháng là null. */
export function monthGrid(month: string): Array<Array<string | null>> {
  const first = `${month}-01`;
  const cells: Array<string | null> = Array.from({ length: weekdayIndex(first) }, () => null);
  for (let day = first; monthOf(day) === month; day = addDays(day, 1)) cells.push(day);
  while (cells.length % 7 !== 0) cells.push(null);
  const rows: Array<Array<string | null>> = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

/** "vừa xong", "10 phút trước", "Hôm qua, 16:20", "18/12, 09:00". */
export function relativeTime(at: string, now = Date.now()): string {
  const ms = Date.parse(at);
  if (Number.isNaN(ms)) return "";
  const minutes = Math.floor((now - ms) / 60000);
  const day = vnDate(ms);
  const today = vnDate(now);
  if (day === today) {
    if (minutes < 1) return "Vừa xong";
    if (minutes < 60) return `${minutes} phút trước`;
    return `Hôm nay, ${vnTime(ms)}`;
  }
  if (day === addDays(today, -1)) return `Hôm qua, ${vnTime(ms)}`;
  return `${dayMonth(day)}, ${vnTime(ms)}`;
}
