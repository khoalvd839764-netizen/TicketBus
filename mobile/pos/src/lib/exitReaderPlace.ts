/** Đầu đọc đang ở ca nào, chiều nào, trạm nào. Không dính React để test được. */
import type { Direction, ExitReaderScheduleItem, ExitReaderScheduleResponse } from "@ticketbus/api-client";
import { findNearestStop, haversineMeters, type GeoStop } from "./gps";
import type { GpsFix } from "./vehicleGps";

/** Sai số tối đa (EXIT_MAX_ACCURACY_M) và tuổi tối đa của lần đo. */
const MAX_ACCURACY_M = 50;
const MAX_FIX_AGE_MS = 20_000;
/** Xa mọi trạm hơn mức này thì coi là chưa biết đang ở trạm nào. */
const MAX_STOP_DISTANCE_M = 500;
/** Chuyến đang chạy server báo trong khoảng này thì còn tin; cũ hơn thì theo chuyến dự kiến. */
const RUNNING_FRESH_MS = 2 * 60_000;

/** Ngày làm việc theo giờ Việt Nam (UTC+7, không đổi giờ mùa). */
export const vnDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

export interface CurrentService {
  item: ExitReaderScheduleItem;
  direction: Direction | null;
}

/**
 * Ca của xe tại thời điểm này. Lịch ngày khác không dùng, trừ ca qua đêm còn đang chạy.
 * `fetchedAt` là lúc tải lịch (cùng đồng hồ với `now`).
 */
export function currentService(schedule: ExitReaderScheduleResponse | null, fetchedAt: number, now: number): CurrentService | null {
  if (!schedule) return null;
  const today = schedule.date === vnDate(now);
  const items = schedule.items.filter((i) => today || Date.parse(i.end_at) > now);
  if (!items.length) return null;
  const fresh = now - fetchedAt <= RUNNING_FRESH_MS;
  const distance = (i: ExitReaderScheduleItem) => Math.max(Date.parse(i.start_at) - now, now - Date.parse(i.end_at), 0);
  const item =
    (fresh ? items.find((i) => i.running_trip_id) : undefined) ??
    [...items].sort((a, b) => distance(a) - distance(b) || Date.parse(b.start_at) - Date.parse(a.start_at))[0];
  if (fresh && item.running_trip_id) return { item, direction: item.direction };
  const departed = item.planned_trips.filter((p) => Date.parse(p.departure_at) <= now);
  const planned = departed[departed.length - 1] ?? item.planned_trips[0];
  return { item, direction: planned?.direction ?? item.direction };
}

/** Màn nghỉ: đầu đọc không bật, và khách lên trước lúc tắt cũng đã hết hạn quẹt xuống. */
export const isResting = (item: Pick<ExitReaderScheduleItem, "reader_enabled" | "accept_until">, now: number): boolean =>
  !item.reader_enabled && !(item.accept_until && Date.parse(item.accept_until) > now);

export const stopsOf = (service: CurrentService | null): GeoStop[] =>
  service?.direction
    ? service.item.stops.filter((s) => s.direction === service.direction).sort((a, b) => a.seq - b.seq)
    : [];

/** Lần đo đủ mới và đủ chính xác để tính tiền; không thì null. */
export function usableFix(fix: GpsFix | null, now: number): GpsFix | null {
  if (!fix || now - fix.at > MAX_FIX_AGE_MS) return null;
  return fix.accuracy_m !== null && fix.accuracy_m <= MAX_ACCURACY_M ? fix : null;
}

/** Trạm hiện tại theo chiều chạy; null khi không xác định được (không bao giờ mặc định trạm đầu). */
export function locateStop(stops: GeoStop[], fix: GpsFix | null, previousIndex: number): { index: number; stop: GeoStop } | null {
  if (!fix || !stops.length) return null;
  const far = (i: number) => haversineMeters(fix, stops[i]) > MAX_STOP_DISTANCE_M;
  let index = findNearestStop(stops, fix.lat, fix.lng, previousIndex);
  // Lên chuyến mới thì xe quay lại đầu tuyến: tìm lại từ đầu
  if (far(index)) index = findNearestStop(stops, fix.lat, fix.lng, 0);
  return far(index) ? null : { index, stop: stops[index] };
}
