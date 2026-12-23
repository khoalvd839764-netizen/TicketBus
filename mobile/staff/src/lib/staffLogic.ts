import { ApiError, type StaffAppAbsenceItem, type StaffShiftItem, type StaffTicketItem } from "@ticketbus/api-client";

export type StaffShiftRole = "CREW" | "CASHIER";

export const PAYROLL_DISCLAIMER = "Tạm tính, số chính thức theo bảng lương của đơn vị";

export const ABSENCE_KIND_LABELS = {
  ANNUAL: "Nghỉ phép",
  SICK: "Nghỉ ốm",
  PERSONAL: "Việc riêng",
} as const;

export const ABSENCE_STATUS_LABELS: Record<StaffAppAbsenceItem["status"], string> = {
  PENDING: "Chờ duyệt",
  APPROVED: "Đã duyệt",
  REJECTED: "Từ chối",
  CANCELLED: "Đã rút",
  EXPIRED: "Hết hạn",
};

export const TICKET_KIND_LABELS = {
  DEVICE: "Máy",
  SHIFT: "Ca làm",
  OTHER: "Khác",
} as const;

export const TICKET_STATUS_LABELS: Record<StaffTicketItem["status"], string> = {
  OPEN: "Đã gửi",
  IN_PROGRESS: "Đang xử lý",
  RESOLVED: "Đã xong",
  CLOSED: "Đã đóng",
};

export const STAFF_ERROR_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Tên đăng nhập hoặc mật khẩu không đúng.",
  CLIENT_ROLE_MISMATCH: "Tài khoản này không thuộc App Nhân viên.",
  ABSENCE_OVERLAP: "Bạn đã có đơn nghỉ trùng ngày đang chờ hoặc đã duyệt.",
  NOTICE_TOO_SHORT: "Xin nghỉ gấp dưới 24 giờ chỉ áp dụng cho nghỉ ốm.",
  SHIFT_ALREADY_OPEN: "Ca đang chạy nên không xin nghỉ trên app được. Gọi điều hành.",
  CANNOT_WITHDRAW_APPROVED: "Không rút được đơn đã duyệt trên app.",
  REOPEN_WINDOW_EXPIRED: "Đã quá 24 giờ từ lúc hoàn tất, không thể mở lại yêu cầu này.",
  INVALID_STATUS: "Trạng thái hiện tại không cho phép thao tác này.",
  NOT_FOUND: "Không tìm thấy dữ liệu yêu cầu.",
  FORBIDDEN: "Bạn không có quyền truy cập.",
  VALIDATION_ERROR: "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
  NETWORK_ERROR: "Mất kết nối mạng.",
  TIMEOUT_ERROR: "Hết thời gian chờ phản hồi từ server.",
};

export function formatStaffError(err: unknown): string {
  if (err instanceof ApiError) {
    const code = err.problem.code;
    if (code && STAFF_ERROR_MESSAGES[code]) {
      return err.problem.detail || STAFF_ERROR_MESSAGES[code];
    }
    return err.problem.detail || err.problem.title || "Đã có lỗi xảy ra.";
  }
  if (err instanceof Error && err.message) return err.message;
  return "Không kết nối được server.";
}

export function roleLabel(role: StaffShiftRole, duty?: string | null): string {
  if (role === "CASHIER") return "Thu ngân";
  if (duty === "DRIVER") return "Nhân viên xe, tài xế";
  return "Nhân viên xe, tiếp viên";
}

export function canWithdrawAbsence(status: StaffAppAbsenceItem["status"]): boolean {
  return status === "PENDING";
}

export function canReopenTicket(ticket: Pick<StaffTicketItem, "status" | "resolved_at">, nowMs = Date.now()): boolean {
  if (ticket.status !== "RESOLVED" || !ticket.resolved_at) return false;
  const resolvedMs = Date.parse(ticket.resolved_at);
  if (Number.isNaN(resolvedMs)) return false;
  return nowMs - resolvedMs <= 24 * 60 * 60 * 1000;
}

export function affectedShiftsForRange(
  shifts: StaffShiftItem[],
  fromDate: string,
  toDate: string,
): StaffShiftItem[] {
  if (!fromDate || !toDate) return [];
  return shifts.filter((s) => s.work_date >= fromDate && s.work_date <= toDate);
}

export function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}

export function formatTimeVn(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function currentMonthIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function todayIso(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
