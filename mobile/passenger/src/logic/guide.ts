/**
 * Hướng dẫn đi theo bước từ một phương án của Tìm đường (docs/04-functions/journey-planning.md).
 * Vị trí chỉ xử lý trên máy. Không phụ thuộc React Native để test được.
 */
import type { JourneyBusLeg, JourneyLeg } from "@ticketbus/api-client";

export type LatLng = [number, number];

export type GuideStep =
  | { kind: "WALK"; leg: number; target: LatLng; targetName: string; path: LatLng[]; toStop: boolean }
  | { kind: "BOARD"; leg: number; target: LatLng; targetName: string; path: LatLng[]; bus: JourneyBusLeg }
  | { kind: "RIDE"; leg: number; target: LatLng; targetName: string; path: LatLng[]; bus: JourneyBusLeg };

export interface GuideFix {
  lat: number;
  lng: number;
  accuracy: number;
  /** m/s; máy không đo được thì null. */
  speed: number | null;
  /** Android báo vị trí giả lập. */
  mocked?: boolean;
}

export interface GuideView {
  /** Mét còn lại: đường chim bay khi đi bộ, dọc đường tuyến khi đi xe. */
  remaining: number;
  /** Đã tới đích của bước. */
  arrived: boolean;
  /** Đi xe: sắp tới trạm xuống. */
  near: boolean;
  /** Đi xe: lệch xa khỏi đường tuyến. */
  offRoute: boolean;
  /** Mét đã đi dọc đường, dùng cho lần đo sau. */
  along: number;
}

/** Sai số lớn hơn mức này thì không dùng để chuyển bước. */
export const MAX_ACCURACY_M = 60;
const WALK_ARRIVE_M = 35;
const RIDE_ARRIVE_M = 60;
/** Nhắc chuẩn bị xuống. */
const NEAR_M = 500;
const OFF_ROUTE_M = 300;
/** Xe đã chạy: nhanh hơn người đi bộ và rời trạm đủ xa, vẫn bám đường tuyến. */
const BUS_SPEED = 4;
const LEFT_STOP_M = 100;
const ON_ROUTE_M = 70;
/** Quãng xe có thể chạy giữa hai lần đo, kể cả khi mất GPS một lúc. */
const AHEAD_M = 1500;

export function distance(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/**
 * Chiếu điểm lên đường: mét từ đầu đường, độ lệch, tổng dài. Đường có thể tự cắt hoặc đi rồi quay lại, nên
 * không chọn đoạn đã qua (`from`) và ưu tiên đoạn ngay phía trước; chỉ xét xa hơn khi quanh đó không có.
 */
export function projectOn(path: LatLng[], p: LatLng, from = 0): { along: number; off: number; total: number } {
  const ky = 111_195;
  const kx = ky * Math.cos((p[0] * Math.PI) / 180);
  let start = 0;
  let best = { along: from, off: Infinity };
  let ahead = { along: from, off: Infinity };
  for (let i = 1; i < path.length; i++) {
    const ax = (path[i - 1][1] - p[1]) * kx;
    const ay = (path[i - 1][0] - p[0]) * ky;
    const dx = (path[i][1] - path[i - 1][1]) * kx;
    const dy = (path[i][0] - path[i - 1][0]) * ky;
    const len = Math.hypot(dx, dy);
    const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (len * len))) : 0;
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    const along = start + t * len;
    // Chênh dưới nửa mét coi như bằng nhau, giữ đoạn tới trước
    if (along >= from - 80 && off < best.off - 0.5) best = { along, off };
    if (along >= from - 80 && along <= from + AHEAD_M && off < ahead.off - 0.5) ahead = { along, off };
    start += len;
  }
  return { ...(ahead.off <= OFF_ROUTE_M / 2 ? ahead : best), total: start };
}

export function buildSteps(legs: JourneyLeg[], destName: string): GuideStep[] {
  return legs.flatMap((leg, i): GuideStep[] => {
    if (leg.mode === "WALK") {
      const next = legs[i + 1];
      const toStop = next?.mode === "BUS";
      const target = leg.path[leg.path.length - 1];
      return [{ kind: "WALK", leg: i, target, targetName: toStop ? next.from_stop.name : destName, path: leg.path, toStop }];
    }
    const from: LatLng = [leg.from_stop.lat, leg.from_stop.lng];
    const to: LatLng = [leg.to_stop.lat, leg.to_stop.lng];
    return [
      { kind: "BOARD", leg: i, target: from, targetName: leg.from_stop.name, path: leg.path, bus: leg },
      { kind: "RIDE", leg: i, target: to, targetName: leg.to_stop.name, path: leg.path, bus: leg },
    ];
  });
}

export function viewStep(step: GuideStep, fix: GuideFix, along = 0): GuideView {
  const p: LatLng = [fix.lat, fix.lng];
  const straight = distance(p, step.target);
  const sure = fix.accuracy <= MAX_ACCURACY_M;
  if (step.kind === "WALK") {
    return { remaining: straight, arrived: sure && straight <= WALK_ARRIVE_M, near: false, offRoute: false, along: 0 };
  }
  const at = projectOn(step.path, p, along);
  if (step.kind === "BOARD") {
    const moving = (fix.speed ?? 0) >= BUS_SPEED;
    return {
      remaining: straight,
      arrived: sure && moving && at.along >= LEFT_STOP_M && at.off <= ON_ROUTE_M,
      near: false,
      offRoute: false,
      along: 0,
    };
  }
  const offRoute = sure && at.off > OFF_ROUTE_M;
  const remaining = offRoute ? straight : Math.max(0, at.total - at.along);
  return {
    remaining,
    arrived: sure && !offRoute && straight <= RIDE_ARRIVE_M,
    near: sure && !offRoute && remaining <= NEAR_M,
    offRoute,
    along: sure && !offRoute ? Math.max(along, at.along) : along,
  };
}

/** Số trạm còn phải qua, tính cả trạm xuống. `stops` là các trạm sau trạm lên tới trạm xuống. */
export function stopsLeft(path: LatLng[], stops: LatLng[], along: number): number {
  let from = 0;
  let left = 0;
  for (const s of stops) {
    from = projectOn(path, s, from).along;
    if (from > along + 20) left += 1;
  }
  return Math.max(1, left);
}

/** Khách đang ở trên chặng này (không phải xem thử từ xa), để bản đồ vẽ theo vị trí thật. */
export function isOnLeg(step: GuideStep, fix: GuideFix): boolean {
  if (fix.accuracy > MAX_ACCURACY_M * 2) return false;
  const p: LatLng = [fix.lat, fix.lng];
  return step.kind === "BOARD" ? distance(p, step.target) <= OFF_ROUTE_M : projectOn(step.path, p).off <= OFF_ROUTE_M;
}
