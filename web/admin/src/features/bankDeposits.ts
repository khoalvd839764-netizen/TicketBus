import type { DepositableShift } from "@ticketbus/api-client";

const VN_OFFSET_MS = 7 * 3600_000;
const two = (n: number) => String(n).padStart(2, "0");

export function shiftVnDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "khong-ro";
  const v = new Date(d.getTime() + VN_OFFSET_MS);
  return `${v.getUTCFullYear()}-${two(v.getUTCMonth() + 1)}-${two(v.getUTCDate())}`;
}

export interface DepositDayGroup {
  day: string;
  shifts: DepositableShift[];
  totalAmount: number;
}

/** Gộp ca chờ nộp theo ngày (giờ Việt Nam), ngày mới nhất lên trước. */
export function groupShiftsByDay(shifts: DepositableShift[]): DepositDayGroup[] {
  const map = new Map<string, DepositableShift[]>();
  for (const s of shifts) {
    const key = shiftVnDayKey(s.opened_at);
    const list = map.get(key) ?? [];
    list.push(s);
    map.set(key, list);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, list]) => ({
      day,
      shifts: list,
      totalAmount: list.reduce((sum, s) => sum + s.amount, 0),
    }));
}

/** Bật/tắt toàn bộ ca của một ngày trong danh sách id đang chọn. */
export function toggleDayShifts(picked: string[], group: DepositDayGroup, checked: boolean): string[] {
  const dayIds = new Set(group.shifts.map((s) => s.shift_id));
  if (checked) {
    const next = new Set(picked);
    for (const id of dayIds) next.add(id);
    return Array.from(next);
  }
  return picked.filter((id) => !dayIds.has(id));
}
