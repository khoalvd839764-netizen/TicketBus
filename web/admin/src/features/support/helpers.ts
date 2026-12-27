import type { SupportTicketItem } from "@ticketbus/api-client";

/** B1: Khóa nút Hoàn tất khi trống cách xử lý hoặc đang chờ Quản lý mà còn số chờ đổi. */
export function canResolveTicket(
  ticket: Pick<SupportTicketItem, "status" | "pending_phone">,
  mode: "it" | "company",
  resolution: string,
): boolean {
  if (!resolution.trim()) return false;
  if (mode === "it" && ticket.status === "WAITING_MANAGER" && Boolean(ticket.pending_phone)) {
    return false;
  }
  return true;
}

/** B1: Câu hướng dẫn đúng theo trạng thái yêu cầu. */
export function ticketActionHint(status: SupportTicketItem["status"]): string | null {
  if (status === "OPEN") return "Nhận yêu cầu rồi mới thao tác được.";
  if (status === "WAITING_MANAGER") return "Đang chờ Quản lý đơn vị xác nhận.";
  return null;
}
