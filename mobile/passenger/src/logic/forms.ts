/** Năm học mặc định theo giờ Việt Nam: từ tháng 9 là năm học mới. */
export function schoolYearFor(now: number): string {
  const d = new Date(now + 7 * 3600_000);
  const start = d.getUTCMonth() >= 8 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${start}-${start + 1}`;
}

/** null = hợp lệ. Server chỉ nhận đúng 12 chữ số. */
export function ekycError(cccd: string, birthYear: string, now: number): string | null {
  if (!/^\d{12}$/.test(cccd.trim())) return "Số CCCD phải đủ 12 chữ số.";
  const year = Number(birthYear.trim());
  const thisYear = new Date(now).getFullYear();
  if (!/^\d{4}$/.test(birthYear.trim()) || year < 1900 || year > thisYear) return `Năm sinh phải từ 1900 đến ${thisYear}.`;
  return null;
}

/** "14/03/2017" hoặc "2017-03-14" thành "2017-03-14"; không phải ngày thật thì null. */
export function isoBirthDate(text: string): string | null {
  const t = text.trim();
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = vn ? `${vn[3]}-${vn[2].padStart(2, "0")}-${vn[1].padStart(2, "0")}` : t;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const at = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Tuổi tròn tại thời điểm `now`, theo giờ Việt Nam. */
export function ageOn(isoBirth: string, now: number): number {
  const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
  const years = Number(today.slice(0, 4)) - Number(isoBirth.slice(0, 4));
  return today.slice(5) < isoBirth.slice(5) ? years - 1 : years;
}
