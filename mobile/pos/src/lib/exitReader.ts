import type { ExitReaderTapResponse } from "@ticketbus/api-client";

export interface OfflineExitEvent {
  event_id: string;
  method: "QR" | "NFC";
  card_uid: string | null;
  stop_seq: number;
  scanned_at: string;
}

/** Kết quả đầu đọc cửa ra: KHÔNG BAO GIỜ trả Đỏ chặn khách xuống. */
export function evaluateOfflineExitTap(
  event: OfflineExitEvent,
  recentExits: Map<string, number>,
  nowMs: number,
  antiPassbackMs = 10 * 60 * 1000,
): { response: ExitReaderTapResponse; queued: boolean } {
  const key = event.card_uid ?? "";
  if (key) {
    const prev = recentExits.get(key);
    if (prev !== undefined && nowMs - prev < antiPassbackMs) {
      return {
        queued: false,
        response: {
          event_id: event.event_id,
          result: "YELLOW",
          message: "Đã quẹt xuống",
          mode: "DUPLICATE",
          stop_seq: event.stop_seq,
          refund_amount: 0,
        },
      };
    }
    recentExits.set(key, nowMs);
  }
  return {
    queued: true,
    response: {
      event_id: event.event_id,
      result: "GREEN",
      message: "Đã ghi nhận xuống · hoàn chênh tính sau",
      mode: "PENDING",
      stop_seq: event.stop_seq,
      refund_amount: 0,
    },
  };
}
