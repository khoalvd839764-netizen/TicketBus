/** Định dạng hiển thị, không phụ thuộc React. Ép múi giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7) (BUG-042). */

const VN_OFFSET_MS = 7 * 3600_000;
const two = (n: number) => String(n).padStart(2, "0");
const toVn = (d: Date) => new Date(d.getTime() + VN_OFFSET_MS);
const isoDay = (d: Date) => {
  const v = toVn(d);
  return `${v.getUTCFullYear()}-${two(v.getUTCMonth() + 1)}-${two(v.getUTCDate())}`;
};

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatTime(iso: string | null | undefined): string {
  const d = parse(iso);
  if (!d) return "—";
  const v = toVn(d);
  return `${two(v.getUTCHours())}:${two(v.getUTCMinutes())}`;
}

/** "22/12/2026, 08:05" (giờ Việt Nam UTC+7) */
export function formatDateTime(iso: string | null | undefined): string {
  const d = parse(iso);
  if (!d) return "—";
  const v = toVn(d);
  return `${two(v.getUTCDate())}/${two(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}, ${two(v.getUTCHours())}:${two(v.getUTCMinutes())}`;
}

/** "Hôm nay 08:10", "Hôm qua 17:45", còn lại "12/11/2026". */
export function formatRecent(iso: string | null | undefined, now = new Date()): string {
  const d = parse(iso);
  if (!d) return "Chưa đăng nhập";
  const yesterday = new Date(now.getTime() - 24 * 3600_000);
  if (isoDay(d) === isoDay(now)) return `Hôm nay ${formatTime(iso)}`;
  if (isoDay(d) === isoDay(yesterday)) return `Hôm qua ${formatTime(iso)}`;
  const v = toVn(d);
  return `${two(v.getUTCDate())}/${two(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
}

export const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase("vi") + text.slice(1);

/** Số giây còn lại dạng phút:giây, 60 thành "1:00". */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** Mã ghép máy 6 ký tự tách đôi cho dễ đối chiếu. */
export function formatPairing(code: string | null | undefined): string {
  if (!code) return "—";
  const raw = code.replace(/\s/g, "");
  return raw.length === 6 ? `${raw.slice(0, 3)} ${raw.slice(3)}` : raw;
}

/** Server đã che; chỉ che thêm nếu còn nguyên số. */
export function ensureMaskedPhone(phone: string | null | undefined): string {
  if (!phone) return "—";
  if (/[x*•]/i.test(phone)) return phone;
  const digits = phone.replace(/\D/g, "");
  return digits.length < 4 ? phone : `${"*".repeat(digits.length - 3)}${digits.slice(-3)}`;
}

export function getMondayOfWeek(offsetWeeks = 0, now = new Date()): string {
  const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  return isoDay(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff + offsetWeeks * 7),
  );
}

export function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return isoDay(new Date(y, m - 1, d + days));
}

export function formatShortDate(dateStr: string): string {
  const [, m, d] = dateStr.split("-");
  return `${d}/${m}`;
}

export function formatMoney(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(amount)) return "—";
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}

export function formatSignedMoney(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(amount)) return "—";
  const rounded = Math.round(amount);
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${rounded.toLocaleString("vi-VN")}đ`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "—";
  return Math.round(value).toLocaleString("vi-VN");
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio == null || Number.isNaN(ratio)) return "—";
  return `${(ratio * 100).toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

export function formatVnDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  const [y, m, d] = dateStr.slice(0, 10).split("-");
  return d && m && y ? `${d}/${m}/${y}` : dateStr;
}

export function todayIsoLocal(): string {
  return isoDay(new Date());
}

export function tomorrowIsoLocal(): string {
  return addDaysIso(todayIsoLocal(), 1);
}

export const MAX_CASH = 1_000_000_000;

/** Chỉ nhận chữ số, hoặc nhóm đúng nghìn bằng cùng một dấu chấm/khoảng trắng, có thể kèm "đ". */
export function parseMoneyInput(text: string): number | null {
  const raw = text
    .replace(/\u00a0/g, " ")
    .trim()
    .replace(/\s*đ$/, "");
  if (!/^(\d+|[1-9]\d{0,2}([. ])\d{3}(\2\d{3})*)$/.test(raw)) return null;
  const value = Number(raw.replace(/[. ]/g, ""));
  return value <= MAX_CASH ? value : null;
}

/** Từ một tỷ trở lên ghi gọn "7,94 tỷ đồng". */
export function formatBigMoney(amount: number): string {
  if (Math.abs(amount) < 1_000_000_000) return formatMoney(amount);
  return `${(amount / 1_000_000_000).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} tỷ đồng`;
}

const WEEKDAYS = ["Chủ Nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];

/** Tên thứ của ngày YYYY-MM-DD, viết thường để ghép giữa câu. */
export function weekdayName(dateStr: string): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  return WEEKDAYS[new Date(y, m - 1, d).getDay()];
}

/** "Thứ Tư, 23/12/2026" */
export function formatWeekdayDate(dateStr: string): string {
  const day = weekdayName(dateStr);
  return `${day.charAt(0).toLocaleUpperCase("vi")}${day.slice(1)}, ${formatVnDate(dateStr)}`;
}

function dayMonth(d: Date): string {
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}`;
}

/** "20/12, 18:10" */
export function formatDayTime(iso: string | null | undefined): string {
  const d = parse(iso);
  return d ? `${dayMonth(d)}, ${formatTime(iso)}` : "—";
}

/** "21/12 lúc 21:10" */
export function formatDayAt(iso: string | null | undefined): string {
  const d = parse(iso);
  return d ? `${dayMonth(d)} lúc ${formatTime(iso)}` : "—";
}

/** Trong ngày chỉ ghi giờ, khác ngày ghi thêm ngày. */
export function formatClock(iso: string | null | undefined, now = new Date()): string {
  const d = parse(iso);
  if (!d) return "—";
  return isoDay(d) === isoDay(now) ? formatTime(iso) : formatDayTime(iso);
}

/** "05:30 – 13:30"; ca qua nửa đêm: "21:30 – 01:30 hôm sau". */
export function formatTimeRange(start: string, end: string): string {
  const a = parse(start);
  const b = parse(end);
  const next = a && b && isoDay(a) !== isoDay(b) ? " hôm sau" : "";
  return `${formatTime(start)} – ${formatTime(end)}${next}`;
}

/** Đã chờ bao lâu kể từ `iso`: phút, giờ, quá hai ngày thì tính ngày. */
export function formatWaited(iso: string | null | undefined, now = new Date()): string {
  const d = parse(iso);
  if (!d) return "—";
  const minutes = Math.max(0, Math.floor((now.getTime() - d.getTime()) / 60000));
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} giờ` : `${Math.floor(hours / 24)} ngày`;
}

/** Đổi thời lượng tính bằng phút sang chữ dễ đọc: "45 phút", "2 giờ 15 phút", "17 ngày 13 giờ". */
export function formatDurationMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  if (total < 60) return `${total} phút`;
  if (total < 1440) {
    const hours = Math.floor(total / 60);
    const rem = total % 60;
    return rem > 0 ? `${hours} giờ ${rem} phút` : `${hours} giờ`;
  }
  const days = Math.floor(total / 1440);
  const remHours = Math.floor((total % 1440) / 60);
  return remHours > 0 ? `${days} ngày ${remHours} giờ` : `${days} ngày`;
}

/** Đổi thời lượng tính bằng giây sang chữ dễ đọc: "40 giây", "3 phút", "17 ngày 13 giờ". */
export function formatDurationSeconds(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  if (total < 60) return `${total} giây`;
  return formatDurationMinutes(Math.floor(total / 60));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): boolean {
  return Boolean(value && UUID_RE.test(value.trim()));
}

/** Rút gọn mã tham chiếu dài (UUID hoặc mã > 12 ký tự) để hiển thị gọn trên bảng. */
export function shortRef(value: string | null | undefined, keep = 8): string {
  if (!value) return "";
  const s = value.trim();
  if (s.length <= keep + 4) return s;
  return `${s.slice(0, keep)}…`;
}

/** Các số tuyến bị trùng trong một danh sách (ví dụ hai tuyến cùng số "03"). */
export function duplicateRouteRefs(routes: Array<{ ref: string }>): Set<string> {
  const counts = new Map<string, number>();
  for (const r of routes) {
    const key = r.ref.trim();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [ref, count] of counts) {
    if (count > 1) dupes.add(ref);
  }
  return dupes;
}

/** Nhãn tuyến dùng chung; nếu truyền `duplicateRefs` mà số tuyến bị trùng thì luôn kèm tên tuyến. */
export function formatRouteLabel(
  route: { ref: string; name?: string | null },
  duplicateRefs?: Set<string>,
): string {
  const name = route.name?.trim();
  const forceName = !duplicateRefs || duplicateRefs.has(route.ref.trim());
  if (name && forceName) return `Tuyến ${route.ref} — ${name}`;
  return `Tuyến ${route.ref}`;
}

/** Chữ đang gõ trong ô tiền: chỉ giữ chữ số và tách hàng nghìn ("50000" thành "50.000"). */
export function groupDigits(text: string): string {
  const digits = text.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Các ngày từ `from` đến `to` (tính cả hai đầu), tối đa `max` ngày. */
export function datesBetween(from: string, to: string, max: number): string[] {
  const days: string[] = [];
  for (let d = from; d <= to && days.length < max; d = addDaysIso(d, 1)) days.push(d);
  return days;
}

/** Số ngày từ hôm nay (giờ VN) tới `date`; âm là đã qua. */
export function daysUntil(date: string, today = todayIsoLocal()): number {
  return Math.round((Date.parse(date.slice(0, 10)) - Date.parse(today)) / (24 * 3600_000));
}
