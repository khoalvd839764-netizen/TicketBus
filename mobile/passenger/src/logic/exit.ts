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
  | { kind: "waiting_stop" }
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
  | { kind: "stop_wait_timeout" }
  | { kind: "cancelled" };

export type ExitSignalStatus =
  | { state: "idle" }
  | { state: "sending" }
  | { state: "delivered"; stop: { seq: number; name: string } | null }
  | { state: "failed" };

export const EXIT_SIGNAL_POLL_MS = 2000;
export const EXIT_SIGNAL_TIMEOUT_MS = 10_000;
export const WAIT_STOP_MAX_SECONDS = 15 * 60;

export const QUICK_FIX_MAX_AGE_MS = 15_000;
export const QUICK_FIX_TIMEOUT_MS = 1000;

export type SignalPosition = { lat: number; lng: number; accuracy_m: number };

/**
 * Tọa độ kèm theo tín hiệu báo POS: chỉ lấy vị trí có sẵn còn mới, chờ tối đa 1 giây.
 * Chưa có quyền, không có hoặc lỗi thì trả rỗng, không bao giờ ném lỗi.
 */
export async function quickSignalPosition(deps: {
  granted: () => Promise<boolean>;
  lastKnown: () => Promise<{ coords: { latitude: number; longitude: number; accuracy: number | null } } | null>;
  timeoutMs?: number;
}): Promise<Partial<SignalPosition>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async (): Promise<Partial<SignalPosition>> => {
    if (!(await deps.granted())) return {};
    const pos = await deps.lastKnown();
    if (!pos || pos.coords.accuracy === null) return {};
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy_m: pos.coords.accuracy };
  };
  try {
    return await Promise.race([
      read(),
      new Promise<Partial<SignalPosition>>((resolve) => {
        timer = setTimeout(() => resolve({}), deps.timeoutMs ?? QUICK_FIX_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

/** Đánh dấu mọi exit_id một lượt chạy đã dùng để bộ gửi nền không đụng vào; xong thì gỡ hết. */
export function claimExitIds(busy: Set<string>, make: () => string) {
  const mine: string[] = [];
  return {
    next: () => {
      const id = make();
      mine.push(id);
      busy.add(id);
      return id;
    },
    release: () => mine.splice(0).forEach((id) => busy.delete(id)),
  };
}

/**
 * Gửi tín hiệu báo xuống xe lên POS, hỏi lại mỗi 2 giây tối đa 10 giây.
 * Chỉ trả "delivered" khi server trả `delivered === true`.
 * Mọi lỗi mạng/timeout đều bắt lại, không bao giờ ném lỗi để không chặn hoàn tiền.
 */
export async function sendAndPollExitSignal(deps: {
  create: () => Promise<{ signal_id: string; stop: { seq: number; name: string } | null; delivered: boolean }>;
  get: (signalId: string) => Promise<{ signal_id: string; stop: { seq: number; name: string } | null; delivered: boolean }>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  aborted?: () => boolean;
  onStatus: (status: ExitSignalStatus) => void;
  pollMs?: number;
  timeoutMs?: number;
}): Promise<ExitSignalStatus> {
  const pollMs = deps.pollMs ?? EXIT_SIGNAL_POLL_MS;
  const timeoutMs = deps.timeoutMs ?? EXIT_SIGNAL_TIMEOUT_MS;
  const startedAt = deps.now();
  deps.onStatus({ state: "sending" });
  try {
    const first = await deps.create();
    if (first.delivered === true) {
      const done: ExitSignalStatus = { state: "delivered", stop: first.stop };
      deps.onStatus(done);
      return done;
    }
    while (deps.now() - startedAt < timeoutMs) {
      if (deps.aborted?.()) break;
      await deps.sleep(pollMs);
      if (deps.aborted?.()) break;
      const next = await deps.get(first.signal_id);
      if (next.delivered === true) {
        const done: ExitSignalStatus = { state: "delivered", stop: next.stop };
        deps.onStatus(done);
        return done;
      }
    }
  } catch {
    // Lỗi tín hiệu không được chặn hay làm chậm việc hoàn tiền
  }
  const failed: ExitSignalStatus = { state: "failed" };
  deps.onStatus(failed);
  return failed;
}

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
  /** Tùy chọn (Mốc 4): danh sách trạm sau trạm lên để chờ tới trạm khi bấm từ trên xe. */
  stops?: Array<{ seq: number; lat: number; lng: number }>;
  boardSeq?: number;
  waitStopSeconds?: number;
  waitStopPollMs?: number;
  /** Tùy chọn (Mốc 4): cấp exit_id mới khi xe rời trạm mà khách còn trên xe. */
  newExitId?: () => string;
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
  /** Trạm sau trạm lên đang ở trong bán kính; không có thì null. */
  const stopAt = (at: { lat: number; lng: number }) => {
    const near = nearestStopAfter(deps.stops ?? [], deps.boardSeq ?? 0, at);
    return near !== null && meters(at, near) <= params.radius_m ? near : null;
  };
  /** Có danh sách trạm và cấp được exit_id mới thì mới chờ tới trạm được. */
  const followsStops = !!deps.stops?.length && !!deps.newExitId;
  /** Trên xe sóng GPS hay chập chờn: hai lỗi này thì đo lại, không bỏ cả lượt chờ. */
  const isTransient = (e: unknown): e is MeasureError =>
    e instanceof MeasureError && (e.problem === "GPS_ACCURACY_LOW" || e.problem === "GPS_UNAVAILABLE");

  /** Server đang bảo chờ xe: rời màn lúc này thì bỏ. Đang mất mạng thì giữ để gửi sau. */
  let currentExitId = ids.exitId;
  let waitingBus = false;
  let saved = false;
  const maxStopWaitMs = (deps.waitStopSeconds ?? WAIT_STOP_MAX_SECONDS) * 1000;
  const stopPollMs = deps.waitStopPollMs ?? 5000;
  const waitStopFrom = deps.now();

  const stopWaitOver = () => deps.now() - waitStopFrom >= maxStopWaitMs;
  /** Đã đo được lần nào chưa, để báo đúng lý do khi hết 15 phút. */
  let measuredOnce = false;

  try {
    attemptLoop: for (;;) {
      let first: Fix;
      if (followsStops) {
        for (;;) {
          deps.onPhase({ kind: "waiting_stop" });
          let failed: MeasureError | null = null;
          try {
            const fix = await measure();
            measuredOnce = true;
            if (stopAt(fix)) {
              first = fix;
              break;
            }
          } catch (error) {
            if (!isTransient(error)) throw error;
            failed = error;
          }
          if (stopWaitOver()) {
            return failed && !measuredOnce ? { kind: "measure_failed", problem: failed.problem } : { kind: "stop_wait_timeout" };
          }
          check();
          await deps.sleep(stopPollMs);
          check();
        }
      } else {
        deps.onPhase({ kind: "measuring" });
        first = await measure();
      }

      const stop = followsStops ? stopAt(first) : null;
      /** Đã ra khỏi bán kính của đúng trạm lần đo 1. */
      const leftStop = (at: { lat: number; lng: number }) => stop !== null && meters(at, stop) > params.radius_m;

      const startedAt = deps.now();
      deps.onPhase({ kind: "countdown", startedAt, first });
      await deps.sleep(Math.max(0, params.second_measure_seconds * 1000 - (deps.now() - startedAt)));
      check();
      let second: Fix;
      try {
        second = await measure();
      } catch (error) {
        // Đang chờ tới trạm thì quay lại chờ, chưa gửi gì nên giữ exit_id
        if (!followsStops || !isTransient(error) || stopWaitOver()) throw error;
        continue attemptLoop;
      }

      // Lần đo 2 đã xa trạm (xe chạy qua trạm mà khách còn trên xe): bỏ lần đo, chờ trạm kế với exit_id mới
      if (leftStop(second)) {
        currentExitId = deps.newExitId!();
        waitingBus = false;
        saved = false;
        continue attemptLoop;
      }

      let payload = buildPayload(currentExitId, ids.scanOnId, first, second);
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
            await deps.drop(currentExitId);
            if (
              deps.newExitId &&
              result.status === "REJECTED" &&
              result.reason_code === "LEFT_STOP_EARLY" &&
              !stopWaitOver()
            ) {
              currentExitId = deps.newExitId();
              waitingBus = false;
              saved = false;
              continue attemptLoop;
            }
            return { kind: "answered", result };
          }
          // Điện thoại đã rời trạm mà xe vẫn ở cạnh: khách còn trên xe, chờ trạm kế
          const latest = payload.offline_samples?.at(-1);
          if (latest && leftStop(latest) && !stopWaitOver()) {
            await deps.drop(currentExitId);
            currentExitId = deps.newExitId!();
            waitingBus = false;
            saved = false;
            continue attemptLoop;
          }
          last = result;
          waitingBus = true;
          deps.onPhase({ kind: "waiting", result });
        } catch (error) {
          if (isFinalError(error)) {
            await deps.drop(currentExitId);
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
        await deps.drop(currentExitId);
        return { kind: "waiting_timeout", result: last };
      }
      return { kind: "saved" };
    }
  } catch (error) {
    if (error instanceof Aborted) {
      if (saved && waitingBus) await deps.drop(currentExitId);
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
