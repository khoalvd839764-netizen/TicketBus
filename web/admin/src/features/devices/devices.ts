import type { AdminDevice } from "@ticketbus/api-client";
import { formatDurationMinutes, formatPairing, formatTime } from "../format";

export function deviceName(d: AdminDevice): string {
  if (d.status === "PENDING") return formatPairing(d.pairing_code);
  return d.name || formatPairing(d.pairing_code);
}

const PREFIX: Partial<Record<AdminDevice["kind"], string>> = {
  POS: "POS",
  EXIT_READER: "CUA",
  COUNTER: "QUAY",
};

/** Tên gợi ý khi duyệt máy chưa đặt tên. */
export function suggestName(d: Pick<AdminDevice, "kind" | "name" | "pairing_code">): string {
  return d.name || `${PREFIX[d.kind] ?? "MAY"}-${d.pairing_code?.slice(-3) ?? "MOI"}`;
}

export function shiftText(shift: AdminDevice["requested_shift"]): string {
  if (!shift) return "";
  const where = shift.route_ref ? `tuyến ${shift.route_ref}` : shift.counter_location;
  return [`ca ${formatTime(shift.start_at)}`, where].filter(Boolean).join(", ");
}

export const CLOCK_SKEW_WARN_MS = 5 * 60 * 1000;

export function isClockSkewWarning(offsetMs: number | null | undefined): boolean {
  return offsetMs != null && Math.abs(offsetMs) > CLOCK_SKEW_WARN_MS;
}

export function formatClockOffset(offsetMs: number | null | undefined): string {
  if (offsetMs == null) return "Chưa có dữ liệu";
  const abs = Math.abs(offsetMs);
  if (abs < 1000) return "Khớp giờ máy chủ";
  const totalSec = Math.round(abs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const dir = offsetMs > 0 ? "máy chậm hơn máy chủ" : "máy nhanh hơn máy chủ";
  if (mins === 0) return `Lệch ${totalSec} giây (${dir})`;
  if (mins >= 60) return `Lệch ${formatDurationMinutes(mins)} (${dir})`;
  return secs === 0
    ? `Lệch ${mins} phút (${dir})`
    : `Lệch ${mins} phút ${secs} giây (${dir})`;
}
