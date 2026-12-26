/** Giờ Việt Nam (UTC+7, không đổi giờ theo mùa). Tự tính để không phụ thuộc Intl trên máy. */
const VN_OFFSET_MS = 7 * 3600_000;
const DAY_MS = 24 * 3600_000;

const two = (n: number) => String(n).padStart(2, "0");

function vn(iso: string | number) {
  const d = new Date((typeof iso === "number" ? iso : Date.parse(iso)) + VN_OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`,
  };
}

export const timeOf = (iso: string) => vn(iso).time;

/** "Hôm nay", "Hôm qua", "21/12" hoặc "21/12/2025" khi khác năm. */
export function dayLabel(iso: string, now: number = Date.now()): string {
  const a = vn(iso);
  const today = vn(now);
  const same = (b: typeof a) => a.y === b.y && a.m === b.m && a.d === b.d;
  if (same(today)) return "Hôm nay";
  if (same(vn(now - DAY_MS))) return "Hôm qua";
  const short = `${two(a.d)}/${two(a.m)}`;
  return a.y === today.y ? short : `${short}/${a.y}`;
}

/** "Hôm nay 07:10", "21/12, 17:30". */
export function dayTimeLabel(iso: string, now: number = Date.now()): string {
  const day = dayLabel(iso, now);
  return day.startsWith("Hôm") ? `${day} ${timeOf(iso)}` : `${day}, ${timeOf(iso)}`;
}

/** Gom các dòng đã xếp mới trước thành từng ngày. */
export function groupByDay<T>(items: T[], getIso: (item: T) => string, now: number = Date.now()) {
  const sections: Array<{ title: string; data: T[] }> = [];
  for (const item of items) {
    const title = dayLabel(getIso(item), now);
    const last = sections[sections.length - 1];
    if (last && last.title === title) last.data.push(item);
    else sections.push({ title, data: [item] });
  }
  return sections;
}
