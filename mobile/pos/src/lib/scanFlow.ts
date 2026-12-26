/** Một lượt quét trên POS (scan-ticket, "Luồng chính"), không dính React để test được. */
import type { PosShift, ScanSubject } from "@ticketbus/api-client";
import type { EventChain, FlushResult } from "./chain";
import { verifyChildQrAtPos } from "./childQr";
import { ageFromBirthYear } from "./format";
import type { GeoPoint } from "./gps";
import { sha256Hex } from "./hmac";
import { fromServer, localOutcome, type Outcome } from "./outcome";
import { verifyDynamicQrAtPos } from "./qrVerify";
import type { RefBundle } from "./reference";
import type { TripLog } from "./shiftLog";
import { MAX_OFFLINE_QUEUE, type PosSqliteStore } from "./sqliteStore";

export interface ScanDeps {
  store: PosSqliteStore;
  chain: EventChain;
  shift: PosShift;
  trip: TripLog;
  ref: RefBundle | null;
  offline: boolean;
  gps: GeoPoint | null;
  newId: () => string;
  flush: () => Promise<FlushResult>;
  onNetFailure: () => void;
  /** Bản giả lập không có khóa thật nên không kiểm được chữ ký mã trẻ em. */
  skipChildCheck?: boolean;
  /** Quá mốc này thì hiện kết quả của máy, yêu cầu vẫn chạy ngầm. */
  showAfterMs: number;
  bgTimeoutMs: number;
}

const sleep = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

/** Chủ thể của lượt, để nhận ra quẹt lại khi mất mạng (hỗ trợ cả QR đã xác thực). */
function subjectKey(s: ScanSubject, qrUserId?: string, childPassId?: string): string | null {
  if (s.method === "NFC") return sha256Hex(`nfc:${s.card_uid}`).slice(0, 16);
  if (s.method === "CCCD") return s.cccd_hash.slice(0, 16);
  if (s.method === "QR") return sha256Hex(`qr:${qrUserId ?? s.qr}`).slice(0, 16);
  if (s.method === "CHILD_QR") return sha256Hex(`child:${childPassId ?? s.qr}`).slice(0, 16);
  return null;
}

/** Ghi một lượt. `eventId` truyền vào khi ghi lại phần còn thiếu của một đợt bán. */
export async function submitScan(deps: ScanDeps, subject: ScanSubject, opts: { eventId?: string } = {}): Promise<Outcome> {
  const { store, chain, trip, ref: data, offline } = deps;
  const method = subject.method;

  // Kiểm chữ ký QR động TB1 ngay tại máy CẢ KHI CÓ MẠNG (dynamic-qr.md)
  let verifiedQrUserId: string | undefined;
  if (subject.method === "QR") {
    const check = verifyDynamicQrAtPos(subject.qr, {
      serverKeys: await store.getServerKeys(),
      isDeviceRevoked: () => false, // hỏi SQLite ngay dưới
      nowSec: Math.floor((Date.now() + deps.shift.clock_offset_ms) / 1000),
      maxSkewSeconds: Number(data?.policy?.QR_MAX_SKEW_SECONDS) || 90,
    });
    if (!check.ok) return localOutcome({ method, color: "RED", code: check.code });
    if (await store.isCertRevoked(check.deviceId)) return localOutcome({ method, color: "RED", code: "DEVICE_CERT_REVOKED" });
    verifiedQrUserId = check.userId;
  }

  // Mã trẻ em: kiểm cờ bật, chữ ký, hạn và danh sách chặn tại máy, cả khi mất mạng
  let childPassId: string | undefined;
  if (subject.method === "CHILD_QR" && !deps.skipChildCheck) {
    const rawEnabled = data?.policy?.CHILD_QR_ENABLED;
    if (rawEnabled !== undefined && !["true", "1", "yes"].includes(String(rawEnabled).trim().toLowerCase())) {
      return localOutcome({ method, color: "RED", code: "CHILD_QR_DISABLED" });
    }
    const check = await verifyChildQrAtPos(subject.qr, {
      serverKeys: await store.getServerKeys(),
      blockedVersion: async (id) => (await store.getBlacklistEntry("CHILD_PASS", id))?.child_qr_version,
      nowMs: Date.now() + deps.shift.clock_offset_ms,
    });
    if (!check.ok) return localOutcome({ method, color: "RED", code: check.code });
    childPassId = check.childPassId;
  }

  const key = subjectKey(subject, verifiedQrUserId, childPassId);

  // Danh sách chặn chỉ đọc từ SQLite, để gỡ chặn là hết chặn ngay.
  const [blType, blKey] =
    subject.method === "NFC"
      ? (["CARD", subject.card_uid] as const)
      : subject.method === "QR"
        ? (["USER", verifiedQrUserId] as const)
        : ([null, null] as const);
  if (blType && blKey) {
    const blocked = await store.getBlacklistEntry(blType, blKey);
    if (blocked) return localOutcome({ method, color: "RED", code: blocked.reason === "DEBT" ? "IN_DEBT" : "BLOCKED" });
  }
  const minAge = Number(data?.policy?.ELDERLY_MIN_AGE) || 60;
  if (
    subject.method === "CCCD" &&
    ageFromBirthYear(
      subject.birth_year,
      Date.now() + deps.shift.clock_offset_ms,
      subject.birth_month,
      subject.birth_day,
    ) < minAge
  ) {
    return localOutcome({ method, color: "RED", code: "AGE_NOT_ELIGIBLE" });
  }
  if (key) {
    const seenAt = trip.subjects[key] ?? (await store.getLastScanAtInTrip(trip.id, key, "ON"));
    if (seenAt) return localOutcome({ method, color: "YELLOW", code: "ALREADY_SCANNED", previousAt: seenAt });
  }

  if (offline && (await store.countQueuedEvents()) >= MAX_OFFLINE_QUEUE) {
    throw new Error(`Hàng đợi đã đầy ${MAX_OFFLINE_QUEUE.toLocaleString("vi-VN")} lượt. Đưa máy tới nơi có mạng để gửi.`);
  }

  // Ngày, tháng sinh chỉ để tính tuổi tại máy: không lưu, không gửi (docs chỉ cho mã băm và năm sinh)
  const sent: ScanSubject =
    subject.method === "CCCD" ? { method: "CCCD", cccd_hash: subject.cccd_hash, birth_year: subject.birth_year } : subject;

  const eventId = opts.eventId ?? deps.newId();
  const stops = data?.stops[trip.direction];
  const entry = await chain.append(
    {
      event_id: eventId,
      shift_id: deps.shift.id,
      kind: "SCAN",
      tap: "ON",
      trip_id: trip.id,
      lat: deps.gps?.lat ?? null,
      lng: deps.gps?.lng ?? null,
      stop_seq: stops?.[trip.stopIndex]?.seq ?? null,
      stop_source: trip.adjusted ? "MANUAL" : deps.gps ? "GPS" : null,
      mode: offline ? "OFFLINE" : "ONLINE",
      pos_result: offline || method === "CASH" ? "GREEN" : null,
      ...sent,
    },
    Date.now(),
    { subjectKey: key, sendState: offline ? "QUEUED" : "SENDING" },
  );

  // Vé của đợt bán đã ghi từ trước (tắt app giữa chừng): không ghi, không gửi lại.
  if (entry.existed) {
    const row = await store.getEvent(eventId);
    const refused = !!row?.server_result && row.server_result !== "GREEN";
    return localOutcome({ method, color: refused ? "RED" : "GREEN", code: refused ? "REJECTED" : "OK", eventId });
  }

  let ack = null as ReturnType<EventChain["ackOf"]>;
  let pending: Outcome["pending"] = "offline";
  if (!offline) {
    const sending = deps.flush();
    // Hiện kết quả cục bộ ở 700 ms; KHÔNG hủy request, tiếp tục chạy ngầm tới 2000 ms.
    const done = await Promise.race([sending, sleep(deps.showAfterMs)]);
    ack = chain.ackOf(eventId) ?? (await chain.claimShown(eventId));
    if (!ack) {
      deps.onNetFailure();
      pending = done && !done.ok ? "offline" : "waiting";
      // Hết 2000 ms vẫn chưa có ack thì đánh dấu QUEUED.
      void Promise.race([sending, sleep(deps.bgTimeoutMs)]).then(async () => {
        if (!chain.ackOf(eventId)) await store.markEventQueued(eventId);
      });
    }
  }

  if (!ack) {
    return localOutcome({ method, color: "GREEN", code: "OK", eventId, pending, fare: subject.method === "CASH" ? subject.cash_amount : null });
  }
  if (ack.status === "REJECTED") return localOutcome({ method, color: "RED", code: "REJECTED", eventId, rejectCode: ack.reject_code });
  if (ack.scan) return fromServer(ack.scan);
  return localOutcome({ method, color: "GREEN", code: "OK", eventId });
}
