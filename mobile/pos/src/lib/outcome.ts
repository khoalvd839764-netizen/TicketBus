import type { ScanCode, ScanMethod, ScanResult } from "@ticketbus/api-client";

/** Kết quả hiện cho tiếp viên. */
export interface Outcome {
  color: "GREEN" | "RED" | "YELLOW";
  code: ScanCode | "REJECTED";
  method: ScanMethod;
  eventId: string | null;
  /** null = chưa biết, server tính sau. */
  fare: number | null;
  isMaxFare: boolean;
  exitMethods: string[];
  previousAt: string | number | null;
  /** Có khi máy tự quyết định vì chưa có trả lời của server. */
  pending: "offline" | "waiting" | null;
  rejectCode: string | null;
}

export function fromServer(scan: ScanResult): Outcome {
  return {
    color: scan.result,
    code: scan.code,
    method: scan.method,
    eventId: scan.event_id,
    fare: scan.fare_charged,
    isMaxFare: scan.is_max_fare,
    exitMethods: scan.exit_methods,
    previousAt: scan.previous_scanned_at,
    pending: null,
    rejectCode: null,
  };
}

export function localOutcome(over: Partial<Outcome> & Pick<Outcome, "method" | "color" | "code">): Outcome {
  return { eventId: null, fare: null, isMaxFare: false, exitMethods: [], previousAt: null, pending: null, rejectCode: null, ...over };
}

const REASONS: Record<Outcome["code"], [string, string]> = {
  OK: ["Hợp lệ", ""],
  ALREADY_SCANNED: ["Không trừ tiền", ""],
  INSUFFICIENT_BALANCE: ["Số dư không đủ", "Khách nạp tiền trên app, hoặc mua vé lẻ bằng tiền mặt"],
  IN_DEBT: ["Đang nợ", "Khách nạp tiền trên app để trả nợ, hoặc mua vé lẻ bằng tiền mặt"],
  BLOCKED: ["Đang bị khóa", "Khách liên hệ quầy vé, hoặc mua vé lẻ bằng tiền mặt"],
  UNKNOWN_CARD: ["Thẻ chưa đăng ký", "Khách mang thẻ đến quầy vé, hoặc mua vé lẻ"],
  QR_INVALID: ["Mã QR không hợp lệ", "Nhờ khách mở lại mã QR trên app TicketBus"],
  QR_EXPIRED: ["Mã QR hết hạn", "Nhờ khách mở lại mã QR trên app rồi quét lại"],
  DEVICE_CERT_REVOKED: ["Điện thoại đã bị hủy đăng ký", "Khách đăng nhập lại app trên máy đang dùng"],
  AGE_NOT_ELIGIBLE: ["Chưa đủ tuổi miễn vé", "Dùng thẻ, QR hoặc mua vé lẻ"],
  CHILD_QR_INVALID: ["Mã trẻ em không hợp lệ", "Nhờ phụ huynh mở mã mới trên app TicketBus"],
  CHILD_QR_EXPIRED: ["Mã trẻ em hết hạn", "Trẻ đủ tuổi cần tài khoản riêng, hoặc mua vé lẻ"],
  CHILD_QR_LOCKED: ["Mã trẻ em đã bị khóa", "Phụ huynh đã khóa hoặc đổi mã; mua vé lẻ bằng tiền mặt"],
  CHILD_QR_DISABLED: ["Mã trẻ em đang tắt", "Mua vé lẻ, hoặc thêm trẻ vào lượt của phụ huynh đi cùng"],
  CHILD_DAILY_LIMIT: ["Hết lượt hôm nay", "Mã đã dùng hết số lượt trong ngày, mua vé lẻ"],
  COMPANION_LIMIT_EXCEEDED: ["Quá số trẻ đi cùng", "Trẻ còn lại mua vé lẻ bằng tiền mặt"],
  PARENT_SCAN_NOT_FOUND: ["Không thấy lượt của phụ huynh", "Quét lại mã hoặc thẻ của phụ huynh rồi thêm trẻ"],
  REJECTED: ["Máy chủ không nhận lượt này", "Thử lại, hoặc bán vé lẻ"],
};

export const reasonOf = (code: Outcome["code"]) => REASONS[code] ?? [code, ""];

export function resultDurationMs(color: Outcome["color"]): number {
  if (color === "RED") return 5000;
  if (color === "YELLOW") return 2500;
  return 1200;
}

export function exitHint(methods: string[]): string {
  const parts = [methods.includes("APP") ? "bấm nút trên app" : "", methods.includes("READER") ? "quẹt ở cửa sau" : ""].filter(Boolean);
  return parts.length ? `Khi xuống: ${parts.join(" hoặc ")} để được hoàn` : "";
}

export const methodName: Record<ScanMethod, string> = {
  QR: "QR",
  NFC: "Thẻ NFC",
  CCCD: "CCCD",
  CASH: "Vé lẻ",
  MANUAL_FREE: "Thủ công",
  APP_GPS: "App",
  COMPANION: "Trẻ đi cùng",
  CHILD_QR: "Mã trẻ em",
};
