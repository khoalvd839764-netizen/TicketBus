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

/** Lọc theo số tuyến hoặc tên, không cần dấu; khớp đúng số lên đầu. Chưa gõ gì thì tuyến đang chọn lên đầu. */
export function filterRoutes<T extends { id: string; ref: string; name: string }>(routes: T[], query: string, selectedId: string | null): T[] {
  const q = plain(query);
  if (!q) return [...routes].sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId));
  const rank = (r: T) => {
    const ref = plain(r.ref);
    if (ref === q || ref === `0${q}`) return 0;
    if (ref.startsWith(q)) return 1;
    return ref.includes(q) || plain(r.name).includes(q) ? 2 : 3;
  };
  return routes
    .map((r) => ({ r, k: rank(r) }))
    .filter((x) => x.k < 3)
    .sort((a, b) => a.k - b.k)
    .map((x) => x.r);
}
