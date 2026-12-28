/** Luồng một lượt quẹt xuống, gửi hàng đợi và đăng nhập của đầu đọc. Không dính React để test được. */
import {
  ApiError,
  decodeDynamicQr,
  type ExitReaderAuthRequest,
  type ExitReaderAuthResponse,
  type ExitReaderSyncResponse,
  type ExitReaderTapRequest,
  type ExitReaderTapResponse,
} from "@ticketbus/api-client";
import type { OfflineExitEvent } from "./exitReader";
import type { ExitReaderStore } from "./exitReaderStore";
import { sha256Hex } from "./hmac";
import { verifyDynamicQrAtPos, type ServerKeyRef } from "./qrVerify";
import { retryDelayMs } from "./revokedSync";

export const cardSubject = (uid: string) => sha256Hex(`nfc:${uid}`).slice(0, 16);

/**
 * Mã đưa trước camera. Khóa chống quẹt lại là khách trong mã (mã đổi mỗi 30–60 giây).
 * Đã có khóa server thì kiểm cả chữ ký và hạn; chưa có thì chỉ giải mã.
 */
export function readExitQr(raw: string, serverKeys: ServerKeyRef[], nowSec: number): { subjectKey: string } | null {
  try {
    if (serverKeys.length) {
      const check = verifyDynamicQrAtPos(raw, { serverKeys, isDeviceRevoked: () => false, nowSec });
      return check.ok ? { subjectKey: sha256Hex(`qr:${check.userId}`).slice(0, 16) } : null;
    }
    const { cert } = decodeDynamicQr(raw);
    return { subjectKey: sha256Hex(`qr:${cert.subjectId}`).slice(0, 16) };
  } catch {
    return null;
  }
}

/** Kết quả hiện cho khách (Q1–Q5). Không có Đỏ. */
export type ExitView =
  | { kind: "REFUND"; amount: number; stopName: string | null; stops: number | null }
  | { kind: "LATER" }
  | { kind: "YELLOW"; stopName: string | null }
  | { kind: "NO_BOARDING" }
  | { kind: "NOT_NEEDED" }
  | { kind: "NO_STOP" }
  | { kind: "UNREADABLE" };

export function viewOf(res: ExitReaderTapResponse, stopName: string | null): ExitView {
  if (res.result === "YELLOW") return { kind: "YELLOW", stopName: res.stop_name ?? stopName };
  if (res.result === "GRAY") {
    if (res.reason === "NO_STOP") return { kind: "NO_STOP" };
    return res.reason === "READER_OFF" ? { kind: "NOT_NEEDED" } : { kind: "NO_BOARDING" };
  }
  if (res.mode !== "ONLINE") return { kind: "LATER" };
  return {
    kind: "REFUND",
    amount: res.refund_amount ?? 0,
    stopName: res.stop_name ?? stopName,
    stops: res.stops_traveled ?? null,
  };
}

export type ExitErrorKind = "auth" | "revoked" | "suspended" | "network" | "other";

/** 401 không phải mất mạng: phải ký đăng nhập lại. */
export function exitErrorKind(err: unknown): ExitErrorKind {
  if (!(err instanceof ApiError)) return "other";
  const { status, code } = err.problem;
  if (code === "DEVICE_SUSPENDED" || (err.problem as { device_status?: string }).device_status === "SUSPENDED") {
    return "suspended";
  }
  if (code === "DEVICE_REVOKED" || code === "DEVICE_NOT_ACTIVE") return "revoked";
  if (status === 401) return "auth";
  return status === 0 || status >= 500 ? "network" : "other";
}

export interface TapDeps {
  store: ExitReaderStore;
  /** false thì không gọi server. */
  online: boolean;
  send: (event: ExitReaderTapRequest) => Promise<ExitReaderTapResponse>;
  /** Quá mốc này thì hiện kết quả của máy, yêu cầu vẫn chạy ngầm. */
  showAfterMs: number;
  onSuccess: () => void;
  /** Gọi một lần cho mỗi lượt: quá mốc, lỗi mạng hoặc 5xx. */
  onFailure: () => void;
  onAuthError: (kind: "auth" | "revoked" | "suspended") => void;
}

export interface TapInput {
  event: OfflineExitEvent;
  subjectKey: string;
  stopName: string | null;
  nowMs: number;
}

/** Ghi SQLite trước, rồi mới gửi; `background` xong khi yêu cầu ngầm đã xử lý xong. */
export async function handleExitTap(deps: TapDeps, input: TapInput): Promise<{ view: ExitView; background: Promise<void> }> {
  const done = Promise.resolve();
  const recorded = await deps.store.record(input.event, input.subjectKey, input.nowMs);
  if (recorded.duplicate) return { view: { kind: "YELLOW", stopName: input.stopName }, background: done };
  // Không biết trạm thì không hứa hoàn
  const local: ExitView = input.event.stop_seq === null ? { kind: "NO_STOP" } : { kind: "LATER" };
  if (!deps.online) return { view: local, background: done };

  let late = false;
  const request = deps.send(recorded.event).then(
    async (res) => {
      if (!late) deps.onSuccess();
      await deps.store.confirm(recorded.event.event_id);
      if (res.result === "GRAY") await deps.store.forget(input.subjectKey);
      return res;
    },
    (err: unknown) => {
      const kind = exitErrorKind(err);
      if (kind === "auth" || kind === "revoked" || kind === "suspended") deps.onAuthError(kind);
      else if (kind === "network" && !late) deps.onFailure();
      return null;
    },
  );
  const background = request.then(
    () => undefined,
    () => undefined,
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((resolve) => {
    timer = setTimeout(() => resolve("slow"), deps.showAfterMs);
  });
  const first = await Promise.race([request, slow]);
  clearTimeout(timer);
  if (first === "slow") {
    late = true;
    deps.onFailure();
    return { view: local, background };
  }
  return { view: first ? viewOf(first, input.stopName) : local, background };
}

/** Gửi hết hàng đợi theo thứ tự số; dừng khi server không nhận thêm được sự kiện nào. */
export async function syncExitQueue(
  store: ExitReaderStore,
  send: (events: ExitReaderTapRequest[]) => Promise<ExitReaderSyncResponse>,
): Promise<void> {
  for (;;) {
    const batch = await store.pending(50);
    if (!batch.length) return;
    const res = await send(
      batch.map((r) => ({
        event_id: r.event_id,
        method: r.method,
        card_uid: r.card_uid,
        qr_token: r.qr_token,
        stop_seq: r.stop_seq,
        scanned_at: r.scanned_at,
        lat: r.lat,
        lng: r.lng,
        device_seq: r.device_seq,
        prev_hmac_hex: r.prev_hmac_hex,
        hmac_hex: r.hmac_hex,
      })),
    );
    const { removed, rejected } = await store.applyResults(res.results);
    if (!removed && !rejected) return;
  }
}

export interface ReaderAuthDeps {
  api: {
    createExitReaderDeviceChallenge: (publicKey: string) => Promise<{ challenge_id: string; nonce: string }>;
    exitReaderAuth: (body: ExitReaderAuthRequest) => Promise<ExitReaderAuthResponse>;
  };
  publicKey: () => Promise<string>;
  sign: (nonce: string) => Promise<string>;
}

/** Ký đúng nonce của /exit-reader/challenge (nonce của client khác bị server từ chối). */
export async function authenticateReader(deps: ReaderAuthDeps): Promise<ExitReaderAuthResponse> {
  const publicKey = await deps.publicKey();
  const challenge = await deps.api.createExitReaderDeviceChallenge(publicKey);
  return deps.api.exitReaderAuth({
    public_key: publicKey,
    challenge_id: challenge.challenge_id,
    signature: await deps.sign(challenge.nonce),
  });
}

/**
 * Một lần đăng nhập tại một thời điểm; lỗi thì giãn cách tăng dần. `force` cho nút "Thử lại".
 * Trả false khi chưa tới giờ thử lại.
 */
export function createReauth(run: () => Promise<void>, now: () => number = Date.now) {
  let running: Promise<boolean> | null = null;
  let attempts = 0;
  let nextAt = 0;
  return (force = false): Promise<boolean> => {
    if (running) return running;
    if (!force && now() < nextAt) return Promise.resolve(false);
    running = run()
      .then(
        () => {
          // Vẫn giãn một nhịp: token mới mà còn 401 thì không đăng nhập dồn dập
          attempts = 0;
          nextAt = now() + retryDelayMs(0);
          return true;
        },
        (err: unknown) => {
          nextAt = now() + retryDelayMs(attempts++);
          throw err;
        },
      )
      .finally(() => {
        running = null;
      });
    return running;
  };
}
