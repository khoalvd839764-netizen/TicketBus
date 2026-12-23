import type { ExitMethod, FareMode, VehiclePositionPayload } from "@ticketbus/api-client";

/** Vị trí cũ hơn mức này coi như mất GPS, không gửi. */
const MAX_FIX_AGE_MS = 20_000;

export interface GpsFix {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  /** Giờ máy lúc đo. */
  at: number;
}

export interface BusPosition {
  lat: number;
  lng: number;
  accuracy_m?: number | null;
  recorded_at: string;
}

/** Chỉ tuyến theo số trạm có bật APP mới cần vị trí xe; chưa tải được cách xuống thì vẫn gửi. */
export const wantsVehiclePosition = (fareMode: FareMode, exitMethods: ExitMethod[] | undefined) =>
  fareMode === "STOP_COUNT" && (!exitMethods || exitMethods.includes("APP"));

/** Lần đo còn mới, ghi theo giờ đo đã chỉnh lệch giờ server. */
export function freshPosition(fix: GpsFix | null, now: number, clockOffsetMs: number): BusPosition | null {
  if (!fix || now - fix.at > MAX_FIX_AGE_MS) return null;
  return { lat: fix.lat, lng: fix.lng, accuracy_m: fix.accuracy_m, recorded_at: new Date(fix.at + clockOffsetMs).toISOString() };
}

export interface VehicleGpsSenderOptions {
  intervalMs?: number;
  isOnline: () => boolean;
  getPosition: () => Promise<BusPosition | null>;
  getTripContext: () => { trip_id?: string | null; vehicle_plate?: string | null } | null;
  send: (payload: VehiclePositionPayload) => Promise<unknown>;
}

/**
 * FE08: gửi vị trí xe định kỳ (mặc định 15 giây/lần) khi có mạng và đang trong chuyến.
 * Tách khỏi hàng đợi HMAC: mất mạng thì bỏ, không xếp hàng.
 */
export function startVehicleGpsSender(opts: VehicleGpsSenderOptions): () => void {
  const intervalMs = opts.intervalMs ?? 15_000;
  let stopped = false;
  let running = false;

  const tick = async () => {
    // Lượt trước chưa xong thì bỏ lượt này
    if (stopped || running || !opts.isOnline()) return;
    running = true;
    try {
      const ctx = opts.getTripContext();
      if (!ctx) return;
      const pos = await opts.getPosition();
      if (!pos || stopped) return;
      await opts.send({
        trip_id: ctx.trip_id ?? null,
        vehicle_plate: ctx.vehicle_plate ?? null,
        lat: pos.lat,
        lng: pos.lng,
        accuracy_m: pos.accuracy_m ?? null,
        recorded_at: pos.recorded_at,
      });
    } catch {
      // Mất mạng thì bỏ qua, không xếp vào hàng đợi lượt quét
    } finally {
      running = false;
    }
  };

  void tick();
  const id = setInterval(() => void tick(), intervalMs);
  return () => {
    stopped = true;
    clearInterval(id);
  };
}

/** Xe giả chạy dọc theo danh sách trạm CHỈ cho bản dev (__DEV__). Bản release trả null. */
export function createDevSimulatedBusPosition(
  stops: Array<{ lat: number; lng: number }>,
): (() => { lat: number; lng: number; accuracy_m: number } | null) {
  if (!__DEV__ || stops.length === 0) {
    return () => null;
  }
  let idx = 0;
  return () => {
    const s = stops[idx % stops.length];
    idx += 1;
    return { lat: s.lat, lng: s.lng, accuracy_m: 10 };
  };
}
