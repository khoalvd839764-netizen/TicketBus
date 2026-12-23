export type StaffShiftRole = "CREW" | "CASHIER";

export function roleLabel(role: StaffShiftRole, duty: "DRIVER" | "ATTENDANT" | null): string {
  if (role === "CASHIER") return "Thu ngân quầy";
  if (duty === "DRIVER") return "Tài xế";
  return "Tiếp viên";
}

export function canWithdrawAbsence(status: string): boolean {
  return status === "PENDING";
}

export function canReopenTicket(status: string, resolvedAtIso: string | null, nowMs: number): boolean {
  if (status !== "RESOLVED" || !resolvedAtIso) return false;
  const elapsed = nowMs - new Date(resolvedAtIso).getTime();
  return elapsed >= 0 && elapsed <= 24 * 3600 * 1000;
}

export function isShortNoticeSickAllowed(hoursBeforeShift: number, kind: "ANNUAL" | "SICK" | "PERSONAL", noticeHours = 24): {
  allowed: boolean;
  urgent: boolean;
} {
  if (hoursBeforeShift >= noticeHours) return { allowed: true, urgent: false };
  if (kind === "SICK") return { allowed: true, urgent: true };
  return { allowed: false, urgent: false };
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}
