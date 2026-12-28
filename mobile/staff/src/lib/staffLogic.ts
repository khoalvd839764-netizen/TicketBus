import {
  ApiError,
  type StaffAbsencePreview,
  type StaffAppAbsenceItem,
  type StaffExcludedHandoverTrip,
  type StaffPayrollResponse,
  type StaffPlannedNotRun,
  type StaffShiftItem,
  type StaffTicketItem,
  type StaffTripItem,
} from "@ticketbus/api-client";
import { addDays, dayMonth, isIsoDate, vnDate, vnTime } from "./vnTime";

export type StaffShiftRole = "CREW" | "CASHIER";
export type Tone = "dark" | "light";
export type BadgeKind = "tot" | "cho" | "xau" | "trungTinh";

export const PAYROLL_DISCLAIMER = "Tạm tính, số chính thức theo bảng lương của đơn vị";

export const ABSENCE_KIND_LABELS = {
  ANNUAL: "Nghỉ phép",
  SICK: "Nghỉ ốm",
  PERSONAL: "Việc riêng",
} as const;

export const ABSENCE_KIND_CHIPS = { ANNUAL: "Phép", SICK: "Ốm", PERSONAL: "Việc riêng" } as const;

export const ABSENCE_STATUS_LABELS: Record<StaffAppAbsenceItem["status"], string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
  CANCELLED: "Đã rút",
  EXPIRED: "Hết hạn",
};

export const ABSENCE_STATUS_TONES: Record<StaffAppAbsenceItem["status"], BadgeKind> = {
  PENDING: "cho",
  APPROVED: "tot",
  REJECTED: "xau",
  CANCELLED: "trungTinh",
  EXPIRED: "trungTinh",
};

export const TICKET_KIND_LABELS: Record<StaffTicketItem["kind"], string> = {
  DEVICE: "Máy",
  ACCOUNT: "Tài khoản",
  NETWORK: "Mạng",
  OTHER: "Khác",
};

export const TICKET_STATUS_LABELS: Record<StaffTicketItem["status"], string> = {
  OPEN: "Đã gửi",
  IN_PROGRESS: "Đang xử lý",
  WAITING_MANAGER: "Chờ Quản lý xác nhận",
  RESOLVED: "Đã xong",
};

export const STAFF_ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Tên đăng nhập hoặc mật khẩu không đúng.",
  CLIENT_ROLE_MISMATCH: "Tài khoản này không thuộc App Nhân viên.",
  ABSENCE_OVERLAP: "Bạn đã có đơn nghỉ trùng ngày đang chờ hoặc đã duyệt.",
  NOTICE_TOO_SHORT: "Gửi quá sát giờ ca, chỉ nhận nghỉ ốm.",
  SHIFT_ALREADY_OPEN: "Ca đang chạy nên không xin nghỉ trên app được. Gọi điều hành.",
  CANNOT_WITHDRAW_APPROVED: "Không rút được đơn đã duyệt trên app. Liên hệ Quản lý đơn vị.",
  REOPEN_WINDOW_EXPIRED: "Đã quá 24 giờ từ lúc hoàn tất, không thể mở lại yêu cầu này.",
  INVALID_STATUS: "Trạng thái hiện tại không cho phép thao tác này.",
  NOT_FOUND: "Không tìm thấy dữ liệu yêu cầu.",
  FORBIDDEN: "Bạn không có quyền truy cập.",
  VALIDATION_ERROR: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
  NETWORK_ERROR: "Mất kết nối mạng.",
  TIMEOUT_ERROR: "Hết thời gian chờ phản hồi từ server.",
};

export type ErrorKind = "offline" | "session" | "forbidden" | "server" | "request";

export function classifyError(err: unknown): ErrorKind {
  if (!(err instanceof ApiError)) return "server";
  const { code, status } = err.problem;
  if (code === "NETWORK_ERROR" || code === "TIMEOUT_ERROR") return "offline";
  if (status === 401) return "session";
  if (status === 403) return "forbidden";
  if (status >= 500) return "server";
  return "request";
}

export function formatStaffError(err: unknown): string {
  if (!(err instanceof ApiError)) return "Đã có lỗi xảy ra. Vui lòng thử lại.";
  const { code, status, detail, title } = err.problem;
  const kind = classifyError(err);
  if (kind === "offline") return STAFF_ERROR_MESSAGES[code] ?? "Mất kết nối mạng.";
  if (kind === "server") return `Máy chủ đang lỗi (${status}). Thử lại sau.`;
  return detail || STAFF_ERROR_MESSAGES[code] || title || "Đã có lỗi xảy ra.";
}

export function roleLabel(role: StaffShiftRole, duty?: string | null): string {
  if (role === "CASHIER") return "Thu ngân";
  if (duty === "DRIVER") return "Nhân viên xe, tài xế";
  return "Nhân viên xe, tiếp viên";
}

export function dutyLabel(duty?: string | null): string {
  return duty === "DRIVER" ? "tài xế" : "tiếp viên";
}

/** Vai trò của tài khoản, dùng ở màn tài khoản và xác nhận đơn vị. */
export function accountRoleLabel(roles: string[]): string {
  const crew = roles.includes("CREW");
  const cashier = roles.includes("CASHIER");
  if (crew && cashier) return "Thu ngân và Nhân viên xe";
  if (cashier) return "Thu ngân";
  if (crew) return "Nhân viên xe";
  return "Nhân viên";
}

/** Đổi kiểu theo vai trò của ca; không có ca cụ thể thì theo vai trò tài khoản. */
export function toneFor(roles: string[], shiftRole?: StaffShiftRole | null): Tone {
  if (shiftRole) return shiftRole === "CASHIER" ? "light" : "dark";
  return roles.includes("CASHIER") && !roles.includes("CREW") ? "light" : "dark";
}

// ---------- Ca làm ----------

export function isWorkingShift(s: Pick<StaffShiftItem, "status">): boolean {
  return s.status !== "CANCELLED" && s.status !== "NEEDS_REPLACEMENT";
}

export function shiftStatusBadge(
  s: Pick<StaffShiftItem, "status" | "end_at">,
  now = Date.now(),
): { label: string; tone: BadgeKind } {
  if (s.status === "CANCELLED") return { label: "Đã hủy", tone: "xau" };
  if (s.status === "NEEDS_REPLACEMENT") return { label: "Cần người thay", tone: "cho" };
  if (s.status === "DRAFT") return { label: "Chưa công bố", tone: "trungTinh" };
  if (s.status === "DONE" || Date.parse(s.end_at) <= now) return { label: "Đã xong", tone: "trungTinh" };
  if (s.status === "OPEN") return { label: "Đang trong ca", tone: "tot" };
  return { label: "Đã phân ca", tone: "tot" };
}

export interface TodayView<T extends StaffShiftItem> {
  /** Ca làm của hôm nay, theo giờ bắt đầu. */
  today: T[];
  /** Ca hôm nay bị hủy hoặc đang cần người thay. */
  inactiveToday: T[];
  /** Ca đang diễn ra hoặc sắp tới nhất trong hôm nay. */
  primary: T | null;
  /** Ca làm kế tiếp sau hôm nay. */
  next: T | null;
}

export function todayView<T extends StaffShiftItem>(shifts: T[], now = Date.now()): TodayView<T> {
  const date = vnDate(now);
  const sorted = [...shifts].sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  const ofToday = sorted.filter((s) => s.work_date === date);
  const today = ofToday.filter(isWorkingShift);
  return {
    today,
    inactiveToday: ofToday.filter((s) => !isWorkingShift(s)),
    primary: today.find((s) => Date.parse(s.end_at) > now) ?? today[today.length - 1] ?? null,
    next: sorted.find((s) => s.work_date > date && isWorkingShift(s)) ?? null,
  };
}

export function durationText(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  if (hours > 0) return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  return `${mins} phút`;
}

export function countdownText(
  s: Pick<StaffShiftItem, "start_at" | "end_at"> & Partial<Pick<StaffShiftItem, "status">>,
  now = Date.now(),
): string {
  if (s.status === "DONE") return "Đã kết ca";
  const start = Date.parse(s.start_at);
  const end = Date.parse(s.end_at);
  if (now < start) return `Bắt đầu sau ${durationText(start - now)}`;
  if (now < end) return `Đang trong ca, còn ${durationText(end - now)}`;
  return "Đã hết giờ ca";
}

export function shiftHours(s: Pick<StaffShiftItem, "start_at" | "end_at">): number {
  return Math.round((Date.parse(s.end_at) - Date.parse(s.start_at)) / 36000) / 100;
}

export function formatHours(hours: number): string {
  return `${String(hours).replace(".", ",")} giờ`;
}

export function placeLabel(s: Pick<StaffShiftItem, "role" | "route_ref" | "counter_location">): string {
  if (s.role === "CASHIER") return s.counter_location || "Quầy vé";
  return s.route_ref ? `tuyến ${s.route_ref}` : "chưa gắn tuyến";
}

export function capitalize(text: string): string {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

/** "05:30 đến 13:30, tuyến 150" */
export function shiftLine(s: StaffShiftItem): string {
  return `${vnTime(s.start_at)} đến ${vnTime(s.end_at)}, ${placeLabel(s)}`;
}

/** Hai ngày kế tiếp. `shifts = null` nghĩa là ngày đó chưa tải được, không được ghi "Nghỉ". */
export function upcomingDays<T extends StaffShiftItem>(
  shifts: T[],
  loadedWeeks: string[],
  now = Date.now(),
): Array<{ date: string; shifts: T[] | null }> {
  const today = vnDate(now);
  return [1, 2].map((offset) => {
    const date = addDays(today, offset);
    const loaded = loadedWeeks.some((ws) => date >= ws && date <= addDays(ws, 6));
    return { date, shifts: loaded ? shifts.filter((s) => s.work_date === date && isWorkingShift(s)) : null };
  });
}

// ---------- Chuyến ----------

export interface TripRow {
  key: string;
  assignmentId: string;
  workDate: string;
  time: string;
  endTime: string | null;
  routeRef: string | null;
  vehiclePlate: string | null;
  isPlanned: boolean;
  direction: "OUT" | "BACK";
  running: boolean;
  handoverMidTrip?: boolean;
  note?: string;
  badge: { label: string; tone: BadgeKind } | null;
}

export function tripBadge(t: StaffTripItem): { label: string; tone: BadgeKind } {
  if (!t.ended_at) return { label: "Đang chạy", tone: "cho" };
  if (t.auto_closed) return { label: "Chờ xác nhận", tone: "cho" };
  if (t.punctuality === "LATE") return { label: `Trễ ${t.late_minutes} phút`, tone: "cho" };
  if (t.punctuality === "ON_TIME") return { label: "Đúng giờ", tone: "tot" };
  if (t.punctuality === "UNSCHEDULED") return { label: "Ngoài lịch", tone: "trungTinh" };
  return { label: "Đã xong", tone: "tot" };
}

const NOT_RUN_BADGES: Record<StaffPlannedNotRun["status"], TripRow["badge"]> = {
  MISSED: { label: "Không chạy", tone: "xau" },
  PENDING_SYNC: { label: "Đang chờ đồng bộ", tone: "cho" },
  UPCOMING: null,
};

/** Trộn chuyến đã chạy với chuyến dự kiến chưa chạy của một ca, theo giờ. */
export function tripRows(
  trips: StaffTripItem[],
  notRun: StaffPlannedNotRun[],
  assignmentId?: string,
): TripRow[] {
  const mine = <T extends { assignment_id: string }>(x: T) => !assignmentId || x.assignment_id === assignmentId;
  const rows: TripRow[] = [
    ...trips.filter(mine).map((t) => ({
      key: t.trip_id,
      assignmentId: t.assignment_id,
      workDate: t.work_date,
      time: vnTime(t.started_at),
      endTime: t.ended_at ? vnTime(t.ended_at) : null,
      routeRef: t.route_ref ?? null,
      vehiclePlate: t.vehicle_plate ?? null,
      isPlanned: false,
      direction: t.direction,
      running: !t.ended_at,
      handoverMidTrip: Boolean(t.handover_mid_trip),
      note: t.handover_mid_trip ? "Đổi người giữa chừng · Tính công ca xuất bến" : undefined,
      badge: tripBadge(t),
    })),
    ...notRun.filter(mine).map((p) => ({
      key: `${p.assignment_id}-${p.planned_departure}-${p.direction}`,
      assignmentId: p.assignment_id,
      workDate: p.work_date,
      time: p.planned_departure,
      endTime: null,
      routeRef: null,
      vehiclePlate: null,
      isPlanned: true,
      direction: p.direction,
      running: false,
      badge: NOT_RUN_BADGES[p.status],
    })),
  ];
  return rows.sort((a, b) => `${a.workDate} ${a.time}`.localeCompare(`${b.workDate} ${b.time}`));
}

/** Chuyến đổi người giữa chừng nhưng xuất bến trước giờ ca nên không tính công cho ca này (BUG-076). */
export function excludedHandoverRows(
  excluded: StaffExcludedHandoverTrip[] | undefined,
  assignmentId?: string,
): TripRow[] {
  if (!excluded?.length) return [];
  return excluded
    .filter((t) => !assignmentId || t.assignment_id === assignmentId)
    .map((t) => ({
      key: `excl-${t.assignment_id}-${t.trip_id}`,
      assignmentId: t.assignment_id,
      workDate: t.work_date,
      time: vnTime(t.started_at),
      endTime: t.ended_at ? vnTime(t.ended_at) : null,
      routeRef: t.route_ref ?? null,
      vehiclePlate: t.vehicle_plate ?? null,
      isPlanned: false,
      direction: t.direction,
      running: false,
      handoverMidTrip: true,
      note: "Xuất bến trước giờ ca (đã tính công cho ca xuất bến)",
      badge: { label: "Không tính công", tone: "trungTinh" as const },
    }))
    .sort((a, b) => `${a.workDate} ${a.time}`.localeCompare(`${b.workDate} ${b.time}`));
}

// ---------- Lương (chỉ trình bày số server trả, app không tự tính) ----------

export type PayrollLine = StaffPayrollResponse["items"][number];

export const PAYROLL_ADJUSTMENT_LABELS: Record<"ALLOWANCE" | "BONUS" | "BACKPAY" | "CORRECTION", string> = {
  ALLOWANCE: "Phụ cấp",
  BONUS: "Thưởng thêm",
  BACKPAY: "Bù thiếu",
  CORRECTION: "Điều chỉnh trừ cộng nhầm",
};

export function formatBonusLine(b: {
  metric: "TRIPS" | "DAYS";
  threshold: number;
  unit_amount: number;
  achieved_value: number;
}): string {
  if (b.metric === "TRIPS") {
    return `Đạt mốc ${b.threshold} chuyến (${b.achieved_value} × ${formatVnd(b.unit_amount)})`;
  }
  return `Đạt mốc ${b.threshold} ngày công (${b.achieved_value} ngày)`;
}

export function formatNextMilestone(m: { metric: "TRIPS" | "DAYS"; threshold: number; remaining: number }): string {
  return `Còn ${m.remaining} ${m.metric === "TRIPS" ? "chuyến" : "ngày công"} nữa đạt mốc ${m.threshold}`;
}

export function formatSignedVnd(amount: number): string {
  return amount > 0 ? `+${formatVnd(amount)}` : formatVnd(amount);
}

export function formatVnd(amount: number): string {
  const n = Math.round(amount);
  return `${n < 0 ? "-" : ""}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}đ`;
}

export function payrollSummary(items: PayrollLine[]): string {
  if (items.length === 0) return "Chưa có ca nào được tính";
  const cashier = items.filter((x) => x.role === "CASHIER").length;
  if (cashier > 0 && cashier < items.length) return `${cashier} ca quầy, ${items.length - cashier} ca trên xe`;
  const byHour = items.every((x) => x.unit === "HOUR");
  const byTrip = items.every((x) => x.unit === "TRIP");
  const parts = [`${items.length} ca`];
  if (byTrip) parts.push(`${items.reduce((s, x) => s + x.trips_count, 0)} chuyến`);
  if (byHour) parts.push(formatHours(Math.round(items.reduce((s, x) => s + x.hours, 0) * 100) / 100));
  const rates = new Set(items.map((x) => x.rate));
  if ((byTrip || byHour) && rates.size === 1 && items[0].rate > 0) {
    parts.push(`${formatVnd(items[0].rate)} mỗi ${byTrip ? "chuyến" : "giờ"}`);
  }
  return parts.join(", ");
}

export function payrollTitle(x: PayrollLine): string {
  return `${dayMonth(x.work_date)}, ${placeLabel(x)}`;
}

/** Chưa có số: chuyến chưa đồng bộ về, hoặc đơn vị chưa khai đơn giá. */
export function payrollAmountText(x: PayrollLine): string {
  if ((x.sync_pending && x.trips_count === 0) || x.rate === 0) return "Chưa có";
  return formatVnd(x.amount);
}

export function payrollDetail(x: PayrollLine, mixedRoles: boolean): { text: string; pending: boolean } {
  if (x.sync_pending && x.trips_count === 0) return { text: "Đang chờ đồng bộ", pending: true };
  let text =
    x.unit === "HOUR"
      ? formatHours(x.hours)
      : x.planned_trips_count > x.trips_count
        ? `${x.trips_count} trên ${x.planned_trips_count} chuyến`
        : `${x.trips_count} chuyến`;
  if (mixedRoles) text = `${x.role === "CASHIER" ? "Thu ngân" : capitalize(dutyLabel(x.duty))}, ${text}`;
  if ((x.handover_trips_count ?? 0) > 0) text = `${text}, ${x.handover_trips_count} chuyến đổi người`;
  if (x.rate === 0) text = `${text}, chưa có đơn giá`;
  return x.sync_pending ? { text: `${text}, đang chờ đồng bộ`, pending: true } : { text, pending: false };
}

export function payrollFormula(x: PayrollLine): string {
  const qty = x.unit === "HOUR" ? formatHours(x.hours) : `${x.trips_count} chuyến`;
  return x.rate > 0 ? `${qty} x ${formatVnd(x.rate)}` : `${qty}, đơn vị chưa khai đơn giá`;
}

/** Mốc mở ca, kết ca của thu ngân so với giờ phân ca (trễ quá 5 phút mới ghi trễ). */
export function counterMarks(x: PayrollLine): Array<{ label: string; badge: { label: string; tone: BadgeKind } | null }> {
  const lateOpen = x.opened_at ? Math.floor((Date.parse(x.opened_at) - Date.parse(x.start_at)) / 60000) : 0;
  const earlyClose = x.closed_at ? Math.floor((Date.parse(x.end_at) - Date.parse(x.closed_at)) / 60000) : 0;
  return [
    {
      label: x.opened_at ? `Mở ca lúc ${vnTime(x.opened_at)}` : "Chưa thấy mở ca",
      badge: !x.opened_at
        ? null
        : lateOpen > 5
          ? { label: `Trễ ${lateOpen} phút`, tone: "cho" }
          : { label: "Đúng giờ", tone: "tot" },
    },
    {
      label: x.closed_at ? `Kết ca lúc ${vnTime(x.closed_at)}` : "Chưa thấy kết ca",
      badge: !x.closed_at
        ? null
        : earlyClose > 5
          ? { label: `Sớm ${earlyClose} phút`, tone: "cho" }
          : { label: "Đúng giờ", tone: "tot" },
    },
  ];
}

// ---------- Đơn nghỉ ----------

export function canWithdrawAbsence(status: StaffAppAbsenceItem["status"]): boolean {
  return status === "PENDING";
}

/** Lỗi của khoảng ngày, báo ngay khi chọn; null là hợp lệ. */
export function rangeError(fromDate: string, toDate: string): string | null {
  if (!isIsoDate(fromDate) || !isIsoDate(toDate)) return "Ngày không đúng định dạng.";
  if (toDate < fromDate) return "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.";
  return null;
}

export function affectedSummary(shifts: StaffShiftItem[]): string {
  if (shifts.length === 1) {
    const s = shifts[0];
    return `${dayMonth(s.work_date)}, ${shiftLine(s)}.`;
  }
  return `${shifts.map((s) => `${dayMonth(s.work_date)} ${placeLabel(s)}`).join(", ")}.`;
}

export interface AbsenceNotice {
  tone: "nhac" | "chan";
  title: string;
  message: string;
}

export function absenceNotice(p: StaffAbsencePreview): AbsenceNotice {
  if (p.blocked_code) {
    return {
      tone: "chan",
      title: p.blocked_code === "ABSENCE_OVERLAP" ? "Trùng ngày với đơn khác" : "Không gửi được đơn này",
      message: p.blocked_message ?? STAFF_ERROR_MESSAGES[p.blocked_code],
    };
  }
  if (p.urgent) {
    const h = p.hours_until_first_shift ?? 0;
    return {
      tone: "chan",
      title: h > 0 ? `Gấp: ca bắt đầu sau ${h} giờ` : "Gấp: ca sắp bắt đầu",
      message: "Đơn được đánh dấu Gấp cho quản lý. Nếu gần giờ mà chưa có trả lời, hãy gọi điều hành.",
    };
  }
  const n = p.affected_shifts.length;
  if (n === 0) return { tone: "nhac", title: "Không có ca nào bị ảnh hưởng", message: "Khoảng ngày này bạn chưa được phân ca." };
  return {
    tone: "nhac",
    title: `${n} ca bị ảnh hưởng`,
    message: `${affectedSummary(p.affected_shifts)} Vẫn là ca của bạn cho đến khi được duyệt.`,
  };
}

// ---------- Hỗ trợ ----------

export function canReopenTicket(ticket: Pick<StaffTicketItem, "status" | "resolved_at">, nowMs = Date.now()): boolean {
  if (ticket.status !== "RESOLVED" || !ticket.resolved_at) return false;
  const resolvedMs = Date.parse(ticket.resolved_at);
  if (Number.isNaN(resolvedMs)) return false;
  return nowMs - resolvedMs <= 24 * 60 * 60 * 1000;
}

export function deviceLine(device: { name: string | null; used_at: string }, now = Date.now()): string {
  const day = vnDate(device.used_at);
  const today = vnDate(now);
  const when = day === today ? "hôm nay" : day === addDays(today, -1) ? "hôm qua" : `ngày ${dayMonth(day)}`;
  return `${device.name || "Máy chưa đặt tên"}, dùng ${when}`;
}

export interface TimelineStep {
  title: string;
  detail: string;
  state: "done" | "current" | "todo";
}

export function ticketTimeline(t: StaffTicketItem): TimelineStep[] {
  const resolved = t.status === "RESOLVED";
  const taken = resolved || t.status !== "OPEN";
  const steps: TimelineStep[] = [
    { title: "Đã gửi", detail: `${vnTime(t.created_at)}, ${dayMonth(t.created_at)}`, state: "done" },
    {
      title: "IT đơn vị nhận",
      detail: taken ? (t.handled_by_name ?? "") : "Đang chờ IT nhận",
      state: taken ? "done" : "todo",
    },
  ];
  if (!resolved) {
    steps.push({
      title: TICKET_STATUS_LABELS[t.status === "WAITING_MANAGER" ? "WAITING_MANAGER" : "IN_PROGRESS"],
      detail: t.resolution ?? "",
      state: taken ? "current" : "todo",
    });
  }
  steps.push({
    title: "Đã xong",
    detail: resolved
      ? [t.resolved_at ? `${vnTime(t.resolved_at)}, ${dayMonth(t.resolved_at)}` : "", t.resolution ?? ""]
          .filter(Boolean)
          .join(". ")
      : "Bạn sẽ nhận thông báo",
    state: resolved ? "done" : "todo",
  });
  return steps;
}

// ---------- Thông báo ----------

export function notificationLook(
  kind: string,
  title: string,
): { icon: "cal" | "check" | "x" | "swap" | "price" | "bell"; href: "/week" | "/absences" | "/support" | null } {
  switch (kind) {
    case "SHIFT_ASSIGNED":
      return { icon: "cal", href: "/week" };
    case "ABSENCE_REVIEWED":
      return { icon: title.includes("từ chối") ? "x" : "check", href: "/absences" };
    case "SUPPORT_RESOLVED":
      return { icon: "check", href: "/support" };
    case "ROUTE_CHANGE":
      return { icon: "swap", href: null };
    case "FARE_CHANGE":
      return { icon: "price", href: null };
    default:
      return { icon: "bell", href: null };
  }
}

/** Chỉ các mã khóa tài khoản mới đăng xuất; 403 của một tài nguyên thì không. */
export function isAccountLocked(err: unknown): boolean {
  return err instanceof ApiError && ["ACCOUNT_NOT_ACTIVE", "ACCOUNT_LOCKED", "USER_LOCKED"].includes(err.problem.code ?? "");
}

/** Nội dung gửi đi, kèm mã tham chiếu nếu có; `over` là số ký tự vượt giới hạn của server. */
export function withReference(text: string, label: string, ref: string, max: number): { value: string; over: number } {
  const value = ref.trim() ? `${text.trim()}\n[${label}: ${ref.trim()}]` : text.trim();
  return { value, over: Math.max(0, value.length - max) };
}
