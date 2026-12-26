export function formatVnd(amount: number): string {
  const digits = Math.abs(Math.round(amount)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${amount < 0 ? "−" : ""}${digits}đ`;
}

/** Giờ Việt Nam (UTC+7), không phụ thuộc múi giờ của máy. */
function vn(value: string | number): Date | null {
  const t = typeof value === "number" ? value : Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t + 7 * 3600_000);
}

const two = (n: number) => String(n).padStart(2, "0");

export function formatTime(value: string | number): string {
  const d = vn(value);
  return d ? `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` : "--:--";
}

export function formatDate(value: string | number): string {
  const d = vn(value);
  return d ? `${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}` : "";
}

export function ageFromBirthYear(
  birthYear: number,
  now: number = Date.now(),
  birthMonth?: number,
  birthDay?: number,
): number {
  const d = vn(now) as Date;
  let age = d.getUTCFullYear() - birthYear;
  if (birthMonth !== undefined && birthDay !== undefined) {
    const curMonth = d.getUTCMonth() + 1;
    const curDay = d.getUTCDate();
    if (curMonth < birthMonth || (curMonth === birthMonth && curDay < birthDay)) {
      age -= 1;
    }
  }
  return age;
}

/** Mã ghép máy "K7M2QX" hiện thành "K7M 2QX". */
export function groupPairingCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`.trim();
}
