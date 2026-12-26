/** Lịch chạy của ca. Server chưa có lịch (BE09); chỉ bản giả lập dựng lịch mẫu để xem màn. */
import type { Direction, ShiftAssignment } from "@ticketbus/api-client";
import type { RefBundle } from "../../lib/reference";

export interface PlannedTrip {
  direction: Direction;
  at: number;
}

const SAMPLE_MINUTES = [10, 62, 114, 170, 225, 280];

export function plannedTrips(mode: "mock" | "real", assignment: ShiftAssignment, ref: RefBundle | null): PlannedTrip[] {
  if (ref?.plannedTrips?.length) {
    return ref.plannedTrips.map((t) => ({ direction: t.direction, at: Date.parse(t.departure_at) }));
  }
  if (mode !== "mock") return [];
  const start = Date.parse(assignment.start_at);
  return SAMPLE_MINUTES.map((m, i) => ({ direction: i % 2 ? "BACK" : "OUT", at: start + m * 60_000 }));
}

/** Trễ bao nhiêu phút; chỉ báo khi trong vòng một giờ. */
export function lateMinutes(at: number, now: number = Date.now()): number {
  const m = Math.floor((now - at) / 60_000);
  return m > 0 && m < 60 ? m : 0;
}
