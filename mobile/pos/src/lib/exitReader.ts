import type { ExitReaderTapRequest, ExitReaderTapResponse } from "@ticketbus/api-client";
import { hmacSha256Hex } from "./hmac";

export interface OfflineExitEvent {
  event_id: string;
  method: "QR" | "NFC";
  card_uid: string | null;
  qr_token?: string | null;
  stop_seq: number | null;
  scanned_at: string;
  lat?: number | null;
  lng?: number | null;
}

export interface SignedExitEvent extends ExitReaderTapRequest {
  device_seq: number;
  prev_hmac_hex: string | null;
  hmac_hex: string;
}

/**
 * Chuỗi được băm cho đầu đọc cửa ra — khớp tuyệt đối với:
 * - packages/api-client/src/types/dot9.ts
 * - backend/app/modules/pos_ops/domain/hmac_chain.py::exit_event_payload
 */
export function buildExitEventPayload(input: {
  event_id: string;
  device_seq: number;
  method: "QR" | "NFC";
  card_uid?: string | null;
  qr_token?: string | null;
  stop_seq: number | null;
  scanned_at?: string | null;
  lat?: number | null;
  lng?: number | null;
}): string {
  const eventIdLower = input.event_id.toLowerCase();
  const ms = input.scanned_at ? String(Date.parse(input.scanned_at)) : "";
  const latE6 =
    input.lat !== undefined && input.lat !== null ? String(Math.floor(input.lat * 1e6 + 0.5)) : "";
  const lngE6 =
    input.lng !== undefined && input.lng !== null ? String(Math.floor(input.lng * 1e6 + 0.5)) : "";
  return `${eventIdLower}|${input.device_seq}|${input.method}|${input.card_uid ?? ""}|${input.qr_token ?? ""}|${input.stop_seq ?? ""}|${ms}|${latE6}|${lngE6}`;
}

export function signExitEvent(
  hmacKeyB64: string,
  prevSeq: number,
  prevHmacHex: string | null,
  event: OfflineExitEvent,
): SignedExitEvent {
  const deviceSeq = prevSeq + 1;
  const eventId = event.event_id.toLowerCase();
  const payload = buildExitEventPayload({
    event_id: eventId,
    device_seq: deviceSeq,
    method: event.method,
    card_uid: event.card_uid ?? null,
    qr_token: event.qr_token ?? null,
    stop_seq: event.stop_seq,
    scanned_at: event.scanned_at,
    lat: event.lat ?? null,
    lng: event.lng ?? null,
  });
  const hmacHex = hmacSha256Hex(hmacKeyB64, prevHmacHex, payload);
  return {
    event_id: eventId,
    method: event.method,
    card_uid: event.card_uid ?? null,
    qr_token: event.qr_token ?? null,
    stop_seq: event.stop_seq,
    scanned_at: event.scanned_at,
    lat: event.lat ?? null,
    lng: event.lng ?? null,
    device_seq: deviceSeq,
    prev_hmac_hex: prevHmacHex,
    hmac_hex: hmacHex,
  };
}

/** Kết quả đầu đọc cửa ra khi mất mạng: KHÔNG BAO GIỜ trả Đỏ chặn khách xuống. */
export function evaluateOfflineExitTap(
  event: OfflineExitEvent,
  recentExits: Map<string, number>,
  nowMs: number,
  antiPassbackMs = 10 * 60 * 1000,
): { response: ExitReaderTapResponse; queued: boolean } {
  const key = event.card_uid || event.qr_token || "";
  if (key) {
    const prev = recentExits.get(key);
    if (prev !== undefined && nowMs - prev < antiPassbackMs) {
      return {
        queued: false,
        response: {
          event_id: event.event_id,
          result: "YELLOW",
          message: "Không cần quẹt lại",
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
      message: "Tiền hoàn tính khi có mạng lại",
      mode: "PENDING",
      stop_seq: event.stop_seq,
      refund_amount: 0,
    },
  };
}

export function exitReaderFormatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString("vi-VN")}đ`;
}
