import type { AdminDevice } from "@ticketbus/api-client";
import { formatPairing, formatTime } from "../format";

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
