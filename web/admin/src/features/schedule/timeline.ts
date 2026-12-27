import type { DispatchShiftItem } from "@ticketbus/api-client";

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MINUTES = 24 * 60;

export interface TimelineWindow {
  /** Giờ bắt đầu trục (nguyên, tính từ 00:00 giờ VN của workDate). */
  startHour: number;
  /** Giờ kết thúc trục (có thể > 24 nếu có ca vắt qua nửa đêm). */
  endHour: number;
  totalMinutes: number;
  /** Các mốc giờ chia trên tiêu đề (cách 2 giờ). */
  ticks: number[];
}

export interface TimelineBarGeom {
  leftPct: number;
  widthPct: number;
  startMin: number;
  endMin: number;
  crossesMidnight: boolean;
}

export interface TimelineRow {
  key: string;
  label: string;
  isCounter: boolean;
  /** Các hàng con (lane) không chồng giờ nhau để không thanh nào che thanh nào. */
  lanes: DispatchShiftItem[][];
  allItems: DispatchShiftItem[];
}

/** Đổi mốc thời gian sang số phút tương đối so với 00:00 giờ Việt Nam của workDate. */
export function minutesRelativeToVnDay(isoOrMs: string | number, workDate: string): number {
  const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  const [y, m, d] = workDate.split("-").map(Number);
  const dayStartUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0) - VN_OFFSET_MS;
  return (ms - dayStartUtcMs) / 60_000;
}

/** Tự nới khung giờ theo ca sớm nhất và muộn nhất; mặc định 05:00 – 22:00. */
export function computeTimelineWindow(
  items: Pick<DispatchShiftItem, "start_at" | "end_at">[],
  workDate: string,
): TimelineWindow {
  let minM = 5 * 60;
  let maxM = 22 * 60;
  for (const it of items) {
    const s = minutesRelativeToVnDay(it.start_at, workDate);
    let e = minutesRelativeToVnDay(it.end_at, workDate);
    if (e <= s) e = s + 60;
    if (s < minM) minM = s;
    if (e > maxM) maxM = e;
  }
  const startHour = Math.max(0, Math.floor(minM / 60));
  const endHour = Math.max(startHour + 2, Math.ceil(maxM / 60));
  const totalMinutes = (endHour - startHour) * 60;
  const ticks: number[] = [];
  for (let h = startHour; h <= endHour; h += 2) {
    ticks.push(h);
  }
  return { startHour, endHour, totalMinutes, ticks };
}

/** Tính vị trí trái (%) và bề rộng (%) của một thanh ca; hỗ trợ ca qua nửa đêm. */
export function computeBarGeometry(
  startAt: string,
  endAt: string,
  workDate: string,
  win: TimelineWindow,
): TimelineBarGeom {
  const startMin = minutesRelativeToVnDay(startAt, workDate);
  let endMin = minutesRelativeToVnDay(endAt, workDate);
  if (endMin <= startMin) endMin = startMin + 60;
  const origin = win.startHour * 60;
  const clampedStart = Math.max(origin, startMin);
  const clampedEnd = Math.min(win.endHour * 60, endMin);
  const rawLeft = ((clampedStart - origin) / win.totalMinutes) * 100;
  const rawWidth = Math.max(0, ((clampedEnd - clampedStart) / win.totalMinutes) * 100);
  const widthPct = Math.min(100 - rawLeft, Math.max(rawWidth, 4));
  return {
    leftPct: Math.max(0, Math.min(96, rawLeft)),
    widthPct,
    startMin,
    endMin,
    crossesMidnight: endMin > DAY_MINUTES,
  };
}

/** Vị trí (%) vạch giờ hiện tại trên trục; null nếu không nằm trong khung giờ ngày đang xem. */
export function computeNowLinePct(
  nowMs: number,
  workDate: string,
  win: TimelineWindow,
): number | null {
  const rel = minutesRelativeToVnDay(nowMs, workDate);
  const origin = win.startHour * 60;
  const limit = win.endHour * 60;
  if (rel < origin || rel > limit) return null;
  return ((rel - origin) / win.totalMinutes) * 100;
}

export function formatTickHour(hour: number): string {
  const mod = hour % 24;
  const hh = String(mod).padStart(2, "0");
  return hour >= 24 ? `${hh}+` : hh;
}

/** Gom ca theo từng xe (hoặc quầy) và tách lane nếu có ca chồng giờ (vd tài xế + tiếp viên). */
export function groupTimelineRows(items: DispatchShiftItem[]): TimelineRow[] {
  const byKey = new Map<string, { label: string; isCounter: boolean; items: DispatchShiftItem[] }>();
  for (const it of items) {
    const isCounter = it.role === "CASHIER" || (!it.vehicle_plate && !it.route);
    const label = isCounter
      ? it.counter_location || "Quầy vé"
      : it.vehicle_plate || "Chưa gắn xe";
    const key = `${isCounter ? "1" : "0"}:${label}`;
    const entry = byKey.get(key);
    if (entry) {
      entry.items.push(it);
    } else {
      byKey.set(key, { label, isCounter, items: [it] });
    }
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "vi"))
    .map(([key, g]) => {
      const sorted = [...g.items].sort((a, b) => a.start_at.localeCompare(b.start_at));
      const lanes: DispatchShiftItem[][] = [];
      for (const item of sorted) {
        const sMs = Date.parse(item.start_at);
        let placed = false;
        for (const lane of lanes) {
          const last = lane[lane.length - 1];
          if (Date.parse(last.end_at) <= sMs) {
            lane.push(item);
            placed = true;
            break;
          }
        }
        if (!placed) lanes.push([item]);
      }
      return { key, label: g.label, isCounter: g.isCounter, lanes, allItems: sorted };
    });
}
