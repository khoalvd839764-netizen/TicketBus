/**
 * Dẫn đường đi bộ theo phố: còn bao xa, chỉ dẫn kế tiếp, lúc nào phải tính lại (docs/04-functions/journey-planning.md).
 * Không phụ thuộc React Native để test được.
 */
import type { WalkRouteResponse, WalkStep } from "@ticketbus/api-client";
import { distance, MAX_ACCURACY_M, projectOn, type GuideFix, type LatLng } from "./guide";

export interface WalkView {
  /** Mét còn lại theo đường đi. */
  remaining: number;
  /** Chỗ rẽ sắp tới và còn bao nhiêu mét. */
  next: WalkStep;
  nextIn: number;
  /** Đang rời khỏi đường đã vẽ. */
  off: boolean;
  along: number;
  /** Phần đường còn phải đi, bắt đầu từ vị trí hiện tại. */
  ahead: LatLng[];
}

/** Lệch quá mức này (cộng sai số GPS) mới tính là đi lệch. */
const OFF_WALK_M = 35;
/** Phải lệch liền mấy lần đo, vì GPS giữa nhà cao tầng hay nhảy. */
const OFF_TIMES = 3;
const RETRY_MS = 15_000;

/** Mét từ đầu đường tới từng chỉ dẫn. */
export function stepMarks(route: WalkRouteResponse): number[] {
  let from = 0;
  return route.steps.map((s) => {
    from = Math.max(from, projectOn(route.path, [s.lat, s.lng], from).along);
    return from;
  });
}

export function viewWalk(route: WalkRouteResponse, marks: number[], fix: GuideFix, along = 0): WalkView {
  const p: LatLng = [fix.lat, fix.lng];
  const at = projectOn(route.path, p, along);
  const sure = fix.accuracy <= MAX_ACCURACY_M;
  const off = sure && at.off > OFF_WALK_M + fix.accuracy;
  const done = off || !sure ? along : at.along;
  let i = marks.findIndex((m, k) => k > 0 && m > done + 5);
  if (i < 0) i = route.steps.length - 1;
  return {
    remaining: Math.max(0, at.total - done),
    next: route.steps[i],
    nextIn: Math.max(0, marks[i] - done),
    off,
    along: done,
    ahead: aheadOf(route.path, done),
  };
}

function aheadOf(path: LatLng[], along: number): LatLng[] {
  let start = 0;
  for (let i = 1; i < path.length; i++) {
    const len = distance(path[i - 1], path[i]);
    if (start + len > along) {
      const k = len ? Math.max(0, along - start) / len : 0;
      const [a, b] = [path[i - 1], path[i]];
      return [[a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], ...path.slice(i)];
    }
    start += len;
  }
  return path.slice(-1);
}

/** Quyết định lúc nào hỏi lại đường: lần đầu, đi lệch liền mấy lần đo, hoặc lần trước chưa được. */
export function createRerouter(now: () => number = Date.now) {
  let offCount = 0;
  let askedAt = -Infinity;
  return {
    /** `off` null là chưa có đường nào. */
    shouldAsk(off: boolean | null): boolean {
      offCount = off ? offCount + 1 : 0;
      const need = off === null ? true : offCount >= OFF_TIMES;
      if (!need || now() - askedAt < RETRY_MS) return false;
      askedAt = now();
      offCount = 0;
      return true;
    },
    reset(): void {
      offCount = 0;
      askedAt = -Infinity;
    },
  };
}

/** Bỏ chỉ dẫn đã tới: "Rẽ trái vào Lê Lợi" kèm khoảng cách tới chỗ rẽ. */
export function walkTitle(view: WalkView): string {
  return view.nextIn < 15 ? view.next.text : `${metres(view.nextIn)} nữa ${view.next.text[0].toLowerCase()}${view.next.text.slice(1)}`;
}

/** GPS chỉ chính xác cỡ vài mét nên làm tròn cho dễ đọc. */
export function metres(m: number): string {
  if (Math.round(m / 10) >= 100) return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}

const ARROWS: Record<string, string> = {
  left: "←",
  right: "→",
  "slight left": "↖",
  "slight right": "↗",
  "sharp left": "↙",
  "sharp right": "↘",
  uturn: "↓",
  arrive: "●",
};
export const arrowOf = (turn: string) => ARROWS[turn] ?? "↑";
