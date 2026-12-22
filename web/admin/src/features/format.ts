/** Định dạng hiển thị, không phụ thuộc React. Giờ theo đồng hồ máy người dùng. */

const two = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

function parse(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatTime(iso: string | null | undefined): string {
  const d = parse(iso);
  return d ? `${two(d.getHours())}:${two(d.getMinutes())}` : "—";
}

/** "22/12/2026, 08:05" */
export function formatDateTime(iso: string | null | undefined): string {
  const d = parse(iso);
  return d
    ? `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}, ${formatTime(iso)}`
    : "—";
}

/** "Hôm nay 08:10", "Hôm qua 17:45", còn lại "12/11/2026". */
export function formatRecent(iso: string | null | undefined, now = new Date()): string {
  const d = parse(iso);
  if (!d) return "Chưa đăng nhập";
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (isoDay(d) === isoDay(now)) return `Hôm nay ${formatTime(iso)}`;
  if (isoDay(d) === isoDay(yesterday)) return `Hôm qua ${formatTime(iso)}`;
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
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
