export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeoStop extends GeoPoint {
  seq: number;
  name: string;
}

/** Xa mọi trạm hơn mức này thì coi là GPS sai, giữ nguyên trạm. */
const MAX_STOP_DISTANCE_M = 500;
const MAX_REVERSE_DISTANCE_M = 1500;
const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Chọn trạm gần nhất theo chiều chạy (không tự lùi khi GPS dao động nhỏ quanh trạm hiện tại).
 */
export function findNearestStop(
  stops: GeoStop[],
  lat: number,
  lng: number,
  currentIndex: number,
  hysteresisMeters: number = 40,
): number {
  if (!stops.length) return 0;
  const pos = { lat, lng };
  const clamped = Math.max(0, Math.min(stops.length - 1, currentIndex));
  let bestIdx = clamped;
  let bestDist = haversineMeters(pos, stops[clamped]);

  // Chỉ xét từ trạm hiện tại trở về sau theo chiều chạy
  for (let i = clamped; i < stops.length; i += 1) {
    const d = haversineMeters(pos, stops[i]);
    if (i === clamped) continue;
    if (d + hysteresisMeters < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestDist <= MAX_STOP_DISTANCE_M ? bestIdx : clamped;
}

const RESUME_RADIUS_M = 60;
const RESUME_MAX_ACCURACY_M = 50;
/** Hai trạm có khi chỉ cách nhau 50 m: phải gần trạm sau hơn trạm đang đứng rõ rệt mới tiến. */
const RESUME_MARGIN_M = 15;

/**
 * Sau khi nhân viên chỉnh tay: chỉ tiến khi GPS chắc chắn xe đã tới một trạm phía sau, để không ghi đè ngay số
 * vừa chỉnh. Chỉ xét vài trạm kế (thêm một trạm mỗi phút không đổi) vì tuyến vòng có trạm xa nằm sát bên.
 * Trả null là giữ nguyên.
 */
export function resumeStop(
  stops: GeoStop[],
  fix: GeoPoint & { accuracy: number | null },
  currentIndex: number,
  sinceChangeMs: number,
): number | null {
  if (fix.accuracy === null || fix.accuracy > RESUME_MAX_ACCURACY_M) return null;
  const last = Math.min(stops.length - 1, currentIndex + 3 + Math.floor(Math.max(0, sinceChangeMs) / 60_000));
  let best: number | null = null;
  let bestDist = Math.min(RESUME_RADIUS_M, haversineMeters(fix, stops[currentIndex]) - RESUME_MARGIN_M);
  for (let i = currentIndex + 1; i <= last; i += 1) {
    const d = haversineMeters(fix, stops[i]);
    if (d < bestDist) {
      best = i;
      bestDist = d;
    }
  }
  return best;
}

/**
 * Cảnh báo chạy ngược chiều (B8): đang ở trạm cuối (chưa kết thúc chuyến)
 * mà xe rời xa trạm cuối và lại gần trạm trước đó quá ngưỡng.
 */
export function detectReverseDirection(
  stops: GeoStop[],
  lat: number,
  lng: number,
  currentIndex: number,
  leaveThresholdMeters: number = 150,
): boolean {
  if (stops.length < 2) return false;
  if (currentIndex < stops.length - 1) return false;
  const pos = { lat, lng };
  const last = stops[stops.length - 1];
  const prev = stops[stops.length - 2];
  const distToLast = haversineMeters(pos, last);
  const distToPrev = haversineMeters(pos, prev);
  return distToLast > leaveThresholdMeters && distToPrev < distToLast && distToPrev <= MAX_REVERSE_DISTANCE_M;
}
