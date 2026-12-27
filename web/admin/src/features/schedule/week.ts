import type { AdminAssignment, AdminUser } from "@ticketbus/api-client";
import { formatTime } from "../format";

export type Slot = "MORNING" | "AFTERNOON";

export const SLOTS: Record<Slot, { label: string; start: string; end: string }> = {
  MORNING: { label: "Sáng (05:30 – 13:30)", start: "05:30", end: "13:30" },
  AFTERNOON: { label: "Chiều (13:30 – 21:30)", start: "13:30", end: "21:30" },
};

/** Các ca còn hiệu lực của một người trong một ngày, ca sớm trước. */
export function assignmentsOn(
  all: AdminAssignment[],
  userId: string,
  date: string,
): AdminAssignment[] {
  return all
    .filter(
      (a) => a.user_id === userId && a.status !== "CANCELLED" && a.start_at.slice(0, 10) === date,
    )
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
}

export function cellText(a: AdminAssignment): {
  tone: "morning" | "afternoon" | "counter";
  top: string;
  sub: string;
} {
  if (a.role === "CASHIER") {
    const hours = `${formatTime(a.start_at).slice(0, 2)}-${formatTime(a.end_at).slice(0, 2)}h`;
    return { tone: "counter", top: a.counter_location || "Quầy", sub: hours };
  }
  const morning = Number(a.start_at.slice(11, 13)) < 12;
  return {
    tone: morning ? "morning" : "afternoon",
    top: morning ? "Sáng" : "Chiều",
    sub: a.route?.ref ?? "—",
  };
}

/** Theo nhiệm vụ ca đã phân; chưa có ca thì theo vai trò. */
export function staffLabel(user: AdminUser, all: AdminAssignment[]): string {
  const duty = all.find((a) => a.user_id === user.id && a.duty)?.duty;
  if (duty) return duty === "DRIVER" ? "Tài xế" : "Tiếp viên";
  const crew = user.roles.some((r) => r.role === "CREW");
  const cashier = user.roles.some((r) => r.role === "CASHIER");
  if (crew && cashier) return "Nhân viên xe, thu ngân";
  return cashier ? "Thu ngân" : "Nhân viên xe";
}

export function buildAssignment(input: {
  userId: string;
  role: "CREW" | "CASHIER";
  date: string;
  slot: Slot;
  duty: "DRIVER" | "ATTENDANT";
  posHolder: boolean;
  routeId: string;
  plate: string;
  counter: string;
  overrideReason?: string;
}) {
  const { start, end } = SLOTS[input.slot];
  const crew = input.role === "CREW";
  const reason = input.overrideReason?.trim();
  return {
    user_id: input.userId,
    role: input.role,
    duty: crew ? input.duty : undefined,
    pos_holder: crew && input.posHolder,
    route_id: crew ? input.routeId : undefined,
    vehicle_plate: crew ? input.plate.trim().toUpperCase() : undefined,
    counter_location: crew ? undefined : input.counter.trim(),
    start_at: `${input.date}T${start}:00+07:00`,
    end_at: `${input.date}T${end}:00+07:00`,
    override_reason: reason || undefined,
  };
}

/** Người đi cùng: nhiệm vụ còn lại, và trên xe đúng một người giữ máy POS. */
export function partnerOf(duty: "DRIVER" | "ATTENDANT", posHolder: boolean) {
  return { duty: duty === "DRIVER" ? ("ATTENDANT" as const) : ("DRIVER" as const), posHolder: !posHolder };
}
