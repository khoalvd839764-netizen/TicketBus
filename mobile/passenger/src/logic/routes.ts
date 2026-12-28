export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface NamedStop extends GeoPoint {
  name: string;
}

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Khoảng cách đường chim bay (mét) giữa hai tọa độ. */
export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Trạm gần nhất với vị trí hiện tại; rỗng nếu tuyến chưa có trạm. */
export function nearestStopOf<T extends NamedStop>(stops: T[], near: GeoPoint): { stop: T; distanceM: number } | null {
  let best: { stop: T; distanceM: number } | null = null;
  for (const s of stops) {
    const d = haversineM(near, s);
    if (!best || d < best.distanceM) best = { stop: s, distanceM: d };
  }
  return best;
}

/** Sắp xếp tuyến có trạm gần nhất lên trước; tuyến chưa biết khoảng cách giữ nguyên thứ tự phía sau. */
export function sortRoutesByNearest<T extends { id: string }>(
  routes: T[],
  nearestByRoute: Record<string, { distanceM: number } | undefined>,
): T[] {
  return routes
    .map((route, idx) => ({ route, idx, dist: nearestByRoute[route.id]?.distanceM ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => (a.dist === b.dist ? a.idx - b.idx : a.dist - b.dist))
    .map((x) => x.route);
}

/** Lọc thông báo thay đổi tuyến/giá vé liên quan tới một tuyến cụ thể. */
export function routeChangeNotices<
  T extends { kind: string; title: string; body: string; data: Record<string, unknown> | null },
>(notifications: T[], route: { id: string; ref: string }): T[] {
  const refEscaped = route.ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const refPattern = new RegExp(`tuyến\\s+${refEscaped}(?![0-9a-zA-Z])`, "i");
  return notifications.filter((n) => {
    if (n.kind !== "ROUTE_CHANGE" && n.kind !== "FARE_CHANGE") return false;
    const data = n.data;
    if (data && (data.route_id === route.id || data.route_ref === route.ref)) return true;
    return refPattern.test(n.title) || refPattern.test(n.body);
  });
}

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();

const plainCache = new Map<string, string>();

/** Nhớ kết quả bỏ dấu cho tên tuyến, số tuyến, tên trạm; không dùng cho từ khóa khách gõ. */
const plainCached = (s: string) => {
  let v = plainCache.get(s);
  if (v === undefined) {
    v = plain(s);
    plainCache.set(s, v);
  }
  return v;
};

function findMatchingStop(stops: NamedStop[] | undefined, plainQuery: string): NamedStop | null {
  if (!stops || !plainQuery) return null;
  return stops.find((s) => plainCached(s.name).includes(plainQuery)) ?? null;
}

/** Trạm đầu tiên khớp từ khóa không dấu khi số và tên tuyến đều không khớp. */
export function matchedStopOf(
  route: { ref: string; name: string },
  stops: NamedStop[] | undefined,
  query: string,
): NamedStop | null {
  const q = plain(query);
  if (!q) return null;
  if (plainCached(route.ref).includes(q) || plainCached(route.name).includes(q)) return null;
  return findMatchingStop(stops, q);
}

/** Lọc theo số tuyến, tên tuyến hoặc tên trạm (nếu có), không cần dấu; khớp số/tên tuyến lên trước. */
export function filterRoutes<T extends { id: string; ref: string; name: string }>(
  routes: T[],
  query: string,
  selectedId: string | null,
  stopsByRoute?: Record<string, NamedStop[] | undefined>,
): T[] {
  const q = plain(query);
  if (!q) return [...routes].sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId));
  const rank = (r: T) => {
    const ref = plainCached(r.ref);
    if (ref === q || ref === `0${q}`) return 0;
    if (ref.startsWith(q)) return 1;
    if (ref.includes(q) || plainCached(r.name).includes(q)) return 2;
    if (stopsByRoute && findMatchingStop(stopsByRoute[r.id], q)) return 3;
    return 4;
  };
  return routes
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k < 4)
    .sort((a, b) => a.k - b.k)
    .map((x) => x.r);
}
