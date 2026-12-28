import type { Direction, ScanMethod } from "@ticketbus/api-client";
import type { SalePlan } from "./sale";

/** Sổ của ca trên máy: để mở lại app giữa ca vẫn còn trạm, số lượt, số tiền. */
export interface TripLog {
  id: string;
  direction: Direction;
  startedAt: string;
  stopIndex: number;
  /** Tiếp viên đã chỉnh trạm bằng tay. */
  adjusted: boolean;
  count: number;
  /** Số lượt của chuyến theo cách lên; thiếu ở sổ của bản cũ. */
  counts?: Partial<Record<ScanMethod, number>>;
  /** Chủ thể đã lên trong chuyến (băm) -> giờ quét, dùng khi mất mạng. */
  subjects: Record<string, number>;
}

export interface Counted {
  method: ScanMethod;
  cash: number;
  tripId: string;
}

export interface ShiftLog {
  shiftId: string;
  /** false: app không theo dõi từ lúc mở ca, số liệu thiếu. */
  complete: boolean;
  cash: number;
  counts: Partial<Record<ScanMethod, number>>;
  trips: number;
  trip: TripLog | null;
  /** Lượt đã tính nhưng server chưa xác nhận. */
  unconfirmed: Record<string, Counted>;
  sale: SalePlan | null;
}

export const newLog = (shiftId: string, complete: boolean): ShiftLog => ({
  shiftId,
  complete,
  cash: 0,
  counts: {},
  trips: 0,
  trip: null,
  unconfirmed: {},
  sale: null,
});

export function startTrip(log: ShiftLog, trip: { id: string; direction: Direction; startedAt: string }): ShiftLog {
  return { ...log, trips: log.trips + 1, sale: null, trip: { ...trip, stopIndex: 0, adjusted: false, count: 0, subjects: {} } };
}

export const endTrip = (log: ShiftLog): ShiftLog => ({ ...log, trip: null, sale: null });

/** Tự đóng chuyến sau 3 giờ nếu tiếp viên quên bấm kết chuyến. */
export const TRIP_AUTO_CLOSE_MS = 3 * 60 * 60 * 1000;

export function isTripExpired(trip: Pick<TripLog, "startedAt"> | null | undefined, nowMs: number = Date.now()): boolean {
  if (!trip?.startedAt) return false;
  const startedAtMs = Date.parse(trip.startedAt);
  return Number.isFinite(startedAtMs) && nowMs - startedAtMs >= TRIP_AUTO_CLOSE_MS;
}

function add(log: ShiftLog, c: Counted, sign: 1 | -1): ShiftLog {
  const trip =
    log.trip && log.trip.id === c.tripId
      ? { ...log.trip, count: log.trip.count + sign, counts: { ...log.trip.counts, [c.method]: (log.trip.counts?.[c.method] ?? 0) + sign } }
      : log.trip;
  return { ...log, trip, cash: log.cash + sign * c.cash, counts: { ...log.counts, [c.method]: (log.counts[c.method] ?? 0) + sign } };
}

/** Tính một lượt cho lên. Gọi lại cùng event_id không tính thêm. */
export function countEvent(log: ShiftLog, eventId: string, c: Counted, confirmed: boolean): ShiftLog {
  if (log.unconfirmed[eventId]) return confirmed ? confirmEvent(log, eventId, true) : log;
  const next = add(log, c, 1);
  return confirmed ? next : { ...next, unconfirmed: { ...next.unconfirmed, [eventId]: c } };
}

/** Server trả lời muộn cho lượt đã tính: từ chối thì trừ lại. */
export function confirmEvent(log: ShiftLog, eventId: string, accepted: boolean): ShiftLog {
  const c = log.unconfirmed[eventId];
  if (!c) return log;
  const unconfirmed = { ...log.unconfirmed };
  delete unconfirmed[eventId];
  const next = { ...log, unconfirmed };
  return accepted ? next : add(next, c, -1);
}

export function summaryRows(counts: ShiftLog["counts"], trips: number): Array<[string, number]> {
  const n = (m: ScanMethod) => counts[m] ?? 0;
  return [
    ["Vé lẻ", n("CASH")],
    ["QR", n("QR")],
    ["Thẻ NFC", n("NFC")],
    ["CCCD", n("CCCD")],
    ["Trẻ em", n("CHILD_QR") + n("COMPANION")],
    ["Lượt thủ công", n("MANUAL_FREE")],
    ["Số chuyến", trips],
  ];
}

/** Phân loại lượt của chuyến đang chạy; null khi máy không có đủ số (cộng lại không khớp tổng). */
export function tripBreakdown(log: ShiftLog): { qrNfc: number; free: number; child: number; cash: number } | null {
  if (!log.complete || !log.trip) return null;
  const n = (m: ScanMethod) => log.trip?.counts?.[m] ?? 0;
  const out = {
    qrNfc: n("QR") + n("NFC"),
    free: n("CCCD") + n("MANUAL_FREE"),
    child: n("CHILD_QR") + n("COMPANION"),
    cash: n("CASH"),
  };
  return out.qrNfc + out.free + out.child + out.cash === log.trip.count ? out : null;
}
