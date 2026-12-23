/**
 * Xác nhận xuống xe (docs/04-functions/exit-confirm.md): máy trạng thái, dựng yêu cầu, hạn gửi lại.
 * Không phụ thuộc React Native để test được.
 */
import { sha256Hex, type ActiveTrip, type ExitConfirmRequest, type ExitConfirmResult, type ExitSample } from "@ticketbus/api-client";
import { isFinalError } from "./request";

export const PENDING_TTL_MS = 24 * 3600_000;

export type Fix = ExitSample & { mocked: boolean };

export type MeasureProblem = "PERMISSION_DENIED" | "GPS_OFF" | "GPS_UNAVAILABLE" | "GPS_ACCURACY_LOW";

export class MeasureError extends Error {
  constructor(public readonly problem: MeasureProblem) {
    super(problem);
    this.name = "MeasureError";
  }
}

export class Aborted extends Error {
  constructor() {
    super("aborted");
    this.name = "Aborted";
  }
}

export type ExitParams = Pick<
  ActiveTrip,
  "countdown_seconds" | "second_measure_seconds" | "radius_m" | "max_accuracy_m" | "poll_interval_seconds" | "wait_seconds"
>;

/** Mặc định theo exit-confirm.md, dùng khi chưa từng nhận tham số của server. */
export const DEFAULT_PARAMS: ExitParams = {
  countdown_seconds: 35,
  second_measure_seconds: 30,
  radius_m: 100,
  max_accuracy_m: 50,
  poll_interval_seconds: 15,
  wait_seconds: 180,
};

export const pickParams = (p: ExitParams): ExitParams => ({
  countdown_seconds: p.countdown_seconds,
  second_measure_seconds: p.second_measure_seconds,
  radius_m: p.radius_m,
  max_accuracy_m: p.max_accuracy_m,
  poll_interval_seconds: p.poll_interval_seconds,
  wait_seconds: p.wait_seconds,
});

/**
 * Giờ đo theo giờ server: giờ máy lúc đo xong cộng độ lệch đã biết.
 * Không dùng `timestamp` của GPS khi có độ lệch, vì không biết nó theo đồng hồ máy hay vệ tinh.
 */
export function toServerTime(fix: Fix, offsetMs: number | null, now: number): Fix {
  return offsetMs === null ? fix : { ...fix, measured_at: new Date(now + offsetMs).toISOString() };
}

const sample = ({ lat, lng, accuracy_m, measured_at }: Fix): ExitSample => ({ lat, lng, accuracy_m, measured_at });

export function buildPayload(exitId: string, scanOnId: string | null, first: Fix, second: Fix): ExitConfirmRequest {
  return {
    exit_id: exitId,
    scan_on_id: scanOnId,
    lat1: first.lat,
    lng1: first.lng,
    accuracy1_m: first.accuracy_m,
    measured_at1: first.measured_at,
    lat2: second.lat,
    lng2: second.lng,
    accuracy2_m: second.accuracy_m,
    measured_at2: second.measured_at,
    is_mocked: first.mocked || second.mocked,
  };
}

/** Hai lần đo đầu giữ nguyên; lần đo sau nối vào `offline_samples`. */
export function appendSample(payload: ExitConfirmRequest, fix: Fix): ExitConfirmRequest {
  return {
    ...payload,
    is_mocked: !!payload.is_mocked || fix.mocked,
    offline_samples: [...(payload.offline_samples ?? []), sample(fix)],
  };
}

/** Làm tròn đúng như chuỗi ký, để số trong JSON và số được ký là một. */
function roundSample(s: ExitSample): ExitSample {
  return {
    lat: Number(s.lat.toFixed(6)),
    lng: Number(s.lng.toFixed(6)),
    accuracy_m: Number(s.accuracy_m.toFixed(1)),
    measured_at: new Date(Date.parse(s.measured_at)).toISOString(),
  };
}

function normalizePayload(p: ExitConfirmRequest): ExitConfirmRequest {
  const first = roundSample({ lat: p.lat1, lng: p.lng1, accuracy_m: p.accuracy1_m, measured_at: p.measured_at1 });
  const second = roundSample({ lat: p.lat2, lng: p.lng2, accuracy_m: p.accuracy2_m, measured_at: p.measured_at2 });
  return {
    ...p,
    exit_id: p.exit_id.toLowerCase(),
    scan_on_id: p.scan_on_id?.toLowerCase() ?? null,
    lat1: first.lat,
    lng1: first.lng,
    accuracy1_m: first.accuracy_m,
    measured_at1: first.measured_at,
    lat2: second.lat,
    lng2: second.lng,
    accuracy2_m: second.accuracy_m,
    measured_at2: second.measured_at,
    ...(p.offline_samples ? { offline_samples: p.offline_samples.map(roundSample) } : {}),
  };
}

const sampleText = (lat: number, lng: number, accuracy: number, at: string) =>
  `${lat.toFixed(6)},${lng.toFixed(6)},${accuracy.toFixed(1)},${Date.parse(at)}`;

/** Chuỗi TBEXIT1 được ký (UTF-8), khớp từng byte với server. */
export function exitSigningText(p: ExitConfirmRequest): string {
  const samples = (p.offline_samples ?? []).map((s) => sampleText(s.lat, s.lng, s.accuracy_m, s.measured_at)).join(";");
  return [
    `TBEXIT1:${p.exit_id.toLowerCase()}`,
    p.scan_on_id?.toLowerCase() ?? "",
    sampleText(p.lat1, p.lng1, p.accuracy1_m, p.measured_at1),
    sampleText(p.lat2, p.lng2, p.accuracy2_m, p.measured_at2),
    p.is_mocked ? "1" : "0",
    sha256Hex(samples),
  ].join("|");
}

export interface ExitSigner {
  sign(alias: string, payload: string): Promise<{ signatureBase64: string }>;
}

/** Ký bằng khóa thiết bị (cùng khóa với QR động): ECDSA P-256 SHA-256, DER base64. */
export async function signExitPayload(
  signer: ExitSigner,
  alias: string,
  payload: ExitConfirmRequest,
): Promise<ExitConfirmRequest> {
  const body = normalizePayload(payload);
  const { signatureBase64 } = await signer.sign(alias, exitSigningText(body));
  return { ...body, signature: signatureBase64 };
}

export class ExitSignError extends Error {
  constructor(cause: unknown) {
    super("sign failed");
    this.name = "ExitSignError";
    this.cause = cause;
  }
}

export const SIGNATURE_HINT =
  "Mở màn Mã QR khi có mạng để đăng ký lại điện thoại này, rồi bấm xác nhận lại.";

export interface PendingExit {
  scanOnId: string | null;
  payload: ExitConfirmRequest;
}

export function isExpired(pending: PendingExit, now: number): boolean {
  const at = Date.parse(pending.payload.measured_at2);
  return !Number.isFinite(at) || now - at > PENDING_TTL_MS;
}

export type ResendOutcome =
  | { kind: "expired" }
  | { kind: "kept" }
  | { kind: "answered"; result: ExitConfirmResult }
  | { kind: "refused"; error: unknown };

/** Gửi lại yêu cầu đã lưu: cùng exit_id, cùng số đo. Khác "kept" nghĩa là bỏ được khỏi máy. */
export async function resendPending(
  pending: PendingExit,
  now: number,
  send: (payload: ExitConfirmRequest) => Promise<ExitConfirmResult>,
  sign: (payload: ExitConfirmRequest) => Promise<ExitConfirmRequest>,
): Promise<ResendOutcome> {
  if (isExpired(pending, now)) return { kind: "expired" };
  try {
    // Bản lưu cũ chưa có chữ ký thì ký trước khi gửi
    const payload = pending.payload.signature ? pending.payload : await sign(pending.payload);
    return { kind: "answered", result: await send(payload) };
  } catch (error) {
    return isFinalError(error) ? { kind: "refused", error } : { kind: "kept" };
  }
}

export type ExitPhase =
  | { kind: "measuring" }
  | { kind: "countdown"; startedAt: number; first: Fix }
  | { kind: "sending" }
  | { kind: "waiting"; result: ExitConfirmResult }
  | { kind: "offline" };

export type ExitEnd =
  | { kind: "answered"; result: ExitConfirmResult }
  | { kind: "waiting_timeout"; result: ExitConfirmResult }
  | { kind: "saved" }
  | { kind: "refused"; error: unknown }
  | { kind: "measure_failed"; problem: MeasureProblem }
  | { kind: "cancelled" };

export interface ExitDeps {
  measure: () => Promise<Fix>;
  send: (payload: ExitConfirmRequest) => Promise<ExitConfirmResult>;
  sign: (payload: ExitConfirmRequest) => Promise<ExitConfirmRequest>;
  save: (pending: PendingExit) => Promise<void>;
  drop: (exitId: string) => Promise<void>;
  /** Ném `Aborted` khi người dùng rời màn. */
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  aborted: () => boolean;
  onPhase: (phase: ExitPhase) => void;
}

export async function runExit(
  deps: ExitDeps,
  params: ExitParams,
  ids: { exitId: string; scanOnId: string | null },
): Promise<ExitEnd> {
  const check = () => {
    if (deps.aborted()) throw new Aborted();
  };
  const measure = async () => {
    const fix = await deps.measure();
    check();
    if (fix.accuracy_m > params.max_accuracy_m) throw new MeasureError("GPS_ACCURACY_LOW");
    return fix;
  };

  /** Server đang bảo chờ xe: rời màn lúc này thì bỏ. Đang mất mạng thì giữ để gửi sau. */
  let waitingBus = false;
  let saved = false;
  try {
    deps.onPhase({ kind: "measuring" });
    const startedAt = deps.now();
    const first = await measure();
    deps.onPhase({ kind: "countdown", startedAt, first });
    await deps.sleep(Math.max(0, params.second_measure_seconds * 1000 - (deps.now() - startedAt)));
    check();
    const second = await measure();

    let payload = buildPayload(ids.exitId, ids.scanOnId, first, second);
    // Ký lại mỗi lần số đo đổi, trước khi lưu và gửi
    const persist = async () => {
      payload = await deps.sign(payload);
      await deps.save({ scanOnId: ids.scanOnId, payload });
    };
    await persist();
    saved = true;

    const waitFrom = deps.now();
    let last: ExitConfirmResult | null = null;
    deps.onPhase({ kind: "sending" });
    for (;;) {
      try {
        const result = await deps.send(payload);
        if (result.status !== "WAITING_BUS") {
          await deps.drop(ids.exitId);
          return { kind: "answered", result };
        }
        last = result;
        waitingBus = true;
        deps.onPhase({ kind: "waiting", result });
      } catch (error) {
        if (isFinalError(error)) {
          await deps.drop(ids.exitId);
          return { kind: "refused", error };
        }
        last = null;
        waitingBus = false;
        deps.onPhase({ kind: "offline" });
      }
      if (deps.now() - waitFrom >= params.wait_seconds * 1000) break;
      check();
      await deps.sleep(params.poll_interval_seconds * 1000);
      check();
      try {
        payload = appendSample(payload, await measure());
        await persist();
      } catch (error) {
        // Một lần đo hỏng thì gửi lại số đo đang có
        if (!(error instanceof MeasureError)) throw error;
      }
    }
    if (last) {
      await deps.drop(ids.exitId);
      return { kind: "waiting_timeout", result: last };
    }
    return { kind: "saved" };
  } catch (error) {
    if (error instanceof Aborted) {
      if (saved && waitingBus) await deps.drop(ids.exitId);
      return { kind: "cancelled" };
    }
    if (error instanceof MeasureError) return { kind: "measure_failed", problem: error.problem };
    throw error;
  }
}

const toRad = (d: number) => (d * Math.PI) / 180;
function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const x = toRad(b.lng - a.lng) * Math.cos(toRad((a.lat + b.lat) / 2));
  const y = toRad(b.lat - a.lat);
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** Trạm gần nhất nằm sau trạm lên, để hiện "Xuống tại …". Server mới là bên quyết định. */
export function nearestStopAfter<T extends { seq: number; lat: number; lng: number }>(
  stops: T[],
  boardSeq: number,
  at: { lat: number; lng: number },
): T | null {
  let best: T | null = null;
  for (const s of stops) {
    if (s.seq > boardSeq && (!best || meters(at, s) < meters(at, best))) best = s;
  }
  return best;
}

export function exitTitle(code: string | null | undefined): string {
  const titles: Record<string, string> = {
    PERMISSION_DENIED: "Chưa cấp quyền vị trí",
    GPS_OFF: "GPS đang tắt",
    GPS_UNAVAILABLE: "Chưa lấy được vị trí",
    GPS_ACCURACY_LOW: "Tín hiệu GPS yếu",
    LEFT_STOP_EARLY: "Bạn đã rời trạm",
    EXIT_STOP_NOT_FOUND: "Chưa ở gần trạm nào",
    VEHICLE_NEAR: "Bạn vẫn đang ở gần xe",
    EXIT_NOT_ON_ROUTE: "Xe chưa ghé trạm này",
    MOCK_LOCATION_DETECTED: "Phát hiện vị trí giả lập",
    EXIT_METHOD_DISABLED: "Tuyến không bật xác nhận trên ứng dụng",
    NO_OPEN_BOARDING: "Không còn lượt lên xe chờ xác nhận",
    EXIT_SIGNATURE_INVALID: "Chưa xác nhận được điện thoại này",
    DEVICE_REQUIRED: "Điện thoại chưa được đăng ký",
    EXIT_REQUEST_EXPIRED: "Yêu cầu xuống xe đã hết hạn",
    EXIT_ID_CONFLICT: "Yêu cầu bị trùng mã",
  };
  return titles[code ?? ""] ?? "Chưa xác nhận được xuống xe";
}

const REFUSAL_HINT: Record<string, string> = {
  EXIT_REQUEST_EXPIRED: "Không thấy lượt lên xe phù hợp trong thời hạn. Nếu bị thu sai, hãy gửi khiếu nại trong Lịch sử.",
  EXIT_ID_CONFLICT: "Mã yêu cầu này đã được dùng. Bấm Thử lại để tạo yêu cầu mới.",
  VEHICLE_NEAR: "Bạn vẫn đang ở gần xe. Xuống xe rồi bấm lại; chưa xuống thì cứ đi tiếp.",
};

/** Câu cho lý do từ chối; mã không có câu riêng thì dùng lời server. */
export const exitMessage = (code: string | null | undefined, fallback: string) => REFUSAL_HINT[code ?? ""] ?? fallback;

export const MEASURE_HINT: Record<MeasureProblem, string> = {
  PERMISSION_DENIED: "Mở Cài đặt, chọn Quyền, bật Vị trí (chính xác) cho ứng dụng rồi bấm lại.",
  GPS_OFF: "Bật Vị trí (GPS) trên điện thoại rồi bấm lại.",
  GPS_UNAVAILABLE: "Ra chỗ thoáng, chờ vài giây rồi bấm lại.",
  GPS_ACCURACY_LOW: "Ra chỗ thoáng và thử lại.",
};
