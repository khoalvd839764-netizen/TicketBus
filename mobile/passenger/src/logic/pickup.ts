/**
 * Báo xe đón khi đã ở trạm (docs/04-functions/pickup-request.md).
 * Không phụ thuộc React Native để test được.
 */
import type { PickupResponse } from "@ticketbus/api-client";
import { distance, type GuideFix, type LatLng } from "./guide";

export const PICKUP_POLL_MS = 5000;
/** Khớp mặc định của server; server mới là nơi quyết định. */
const NEAR_STOP_M = 100;
const ACCURACY_M = 50;
/** Rời trạm quá mức này thì tự hủy; rộng hơn mức cho báo để GPS nhảy không hủy nhầm. */
const LEFT_STOP_M = 200;
const LEFT_TIMES = 3;

export type PickupPlace = "NO_GPS" | "WEAK" | "FAR" | "AT_STOP";

export function pickupPlace(fix: GuideFix | null, stop: LatLng): PickupPlace {
  if (!fix) return "NO_GPS";
  if (fix.accuracy > ACCURACY_M) return "WEAK";
  return distance([fix.lat, fix.lng], stop) <= NEAR_STOP_M ? "AT_STOP" : "FAR";
}

/** Đếm số lần đo liền nhau thấy khách đã rời trạm. */
export function createLeaveWatch() {
  let times = 0;
  return (fix: GuideFix, stop: LatLng): boolean => {
    const away = fix.accuracy <= ACCURACY_M && distance([fix.lat, fix.lng], stop) > LEFT_STOP_M;
    times = away ? times + 1 : 0;
    return times >= LEFT_TIMES;
  };
}

export interface PickupText {
  tone: "ok" | "wait";
  title: string;
  note: string;
}

const WAVE = "Khi xe tới, bạn vẫn nên vẫy xe.";

/** Chỉ nói "đã báo" khi có máy soát vé đang hiện yêu cầu. `lost`: điện thoại đang không hỏi được server. */
export function pickupText(p: PickupResponse, lost: boolean): PickupText {
  if (lost) {
    return { tone: "wait", title: "Mất mạng, chưa biết xe đã nhận chưa", note: WAVE };
  }
  const bus = p.nearest_bus;
  if (p.delivered && bus) {
    const where = bus.stops_away === 0 ? "đang tới trạm này" : `còn ${bus.stops_away} trạm`;
    return { tone: "ok", title: `Đã báo tới xe tuyến ${bus.route_ref}, ${where}`, note: WAVE };
  }
  if (bus) {
    return {
      tone: "wait",
      title: `Xe gần nhất (tuyến ${bus.route_ref}) còn ${bus.stops_away} trạm`,
      note: `Nhân viên sẽ thấy bạn khi xe còn cách ${p.show_stops} trạm. ${WAVE}`,
    };
  }
  return { tone: "wait", title: "Chưa xe nào nhận được", note: `Có thể chưa có xe tới gần, hoặc xe đang mất mạng. ${WAVE}` };
}
