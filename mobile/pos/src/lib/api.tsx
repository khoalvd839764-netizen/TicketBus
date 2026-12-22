import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  ApiError,
  createApiClient,
  type AuthTokens,
  type DeviceProof,
  type Direction,
  type EnrollmentPending,
  type PosLoginResult,
  type PosShift,
  type ScanSubject,
  type SessionInfo,
  type ShiftAssignment,
  type ShiftSummary,
} from "@ticketbus/api-client";
import { generateKeyPair, getKeyInfo, sign } from "@ticketbus/tb-keystore";
import { EventChain, type Ack } from "./chain";
import { classifyCode } from "./codes";
import { ageFromBirthYear } from "./format";
import { cccdHash, sha256Hex } from "./hmac";
import { delLong, readJson, serial, writeJson } from "./kv";
import { fromServer, localOutcome, type Outcome } from "./outcome";
import { loadReference, type RefBundle } from "./reference";
import { receiptNo } from "./sale";
import { confirmEvent, countEvent, endTrip as logEndTrip, newLog, startTrip as logStartTrip, type ShiftLog } from "./shiftLog";
import { playResult } from "./sound";
import { clearAuth, kv, loadAuth, loadDevice, nextReceiptNumber, saveAuth, saveDevice, type DeviceLabel, type PosAuth } from "./storage";
import { moveStop } from "./stops";
import { createRandom, uuid7, type RandomBytes } from "./uuid7";

const POS_KEY_ALIAS = "ticketbus_pos_device_key";
/** Quá mốc này thì hiện kết quả của máy, yêu cầu vẫn chạy ngầm (scan-ticket). */
const SHOW_LOCAL_AFTER_MS = 700;
const RETRY_EVERY_MS = 8000;
const KEY_SHIFT = "tb_pos_shift";
const KEY_LOG = "tb_pos_shiftlog";
const KEY_SUMMARY = "tb_pos_summary";

export type DeviceStatusState =
  | { kind: "PENDING"; pending: EnrollmentPending }
  | { kind: "REJECTED"; reason?: string }
  | { kind: "COMPANY_MISMATCH"; deviceCompanyName?: string; userCompanyName?: string };

export interface RefState {
  status: "idle" | "loading" | "ok" | "error";
  data: RefBundle | null;
  error: string | null;
}

/** Phiếu kết ca, kèm nhiệm vụ để ghi trên phiếu sau khi ca đã đóng. */
export type ClosedShift = ShiftSummary & { duty: "DRIVER" | "ATTENDANT" | null };

export interface Flash {
  outcome: Outcome;
  /** Số hiển thị riêng cho màn kết quả (CCCD: tuổi). */
  age?: number;
  children?: number;
}

export interface LastCard {
  outcome: Outcome;
  at: number;
}

/** Công tắc giả lập, chỉ bật được ở bản dev. */
export interface DevFlags {
  holdResult: boolean;
  paperOut: boolean;
  reverseWarn: boolean;
  codeHint: boolean;
}

export interface QueueState {
  pending: number;
  /** Lượt của tài khoản khác còn nằm trên máy. */
  otherPending: number;
  oldestAt: number | null;
  lastSentAt: number | null;
  rejected: number;
}

export function errorCode(err: unknown): string | null {
  return err instanceof ApiError ? err.problem.code : null;
}

export function formatPosError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.problem.code === "NETWORK_ERROR" || err.problem.code === "TIMEOUT_ERROR") {
      return "Mất kết nối mạng. Kiểm tra Wi-Fi hoặc 4G rồi thử lại.";
    }
    if (err.problem.status >= 500) return "Máy chủ đang lỗi. Thử lại sau ít phút.";
    return err.problem.detail || err.problem.title || "Đã có lỗi xảy ra.";
  }
  return err instanceof Error ? err.message : "Đã có lỗi xảy ra.";
}

const sleep = (ms: number) => new Promise<null>((r) => setTimeout(() => r(null), ms));

/** Mã tài khoản trong QR tạm (dev, giả lập); QR ký thật làm ở FE05. */
const qrAccount = (qr: string) => /^(?:DEVQR|TBQR):([^:]+):/.exec(qr)?.[1] ?? null;

/** Chủ thể của lượt, để nhận ra quẹt lại khi mất mạng. */
function subjectKey(s: ScanSubject): string | null {
  if (s.method === "NFC") return sha256Hex(`nfc:${s.card_uid}`).slice(0, 16);
  if (s.method === "CCCD") return s.cccd_hash.slice(0, 16);
  if (s.method === "QR") return sha256Hex(`qr:${qrAccount(s.qr) ?? s.qr}`).slice(0, 16);
  return null;
}

function usePosState() {
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [device, setDevice] = useState<DeviceLabel | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<DeviceStatusState | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [shift, setShiftState] = useState<PosShift | null>(null);
  const [log, setLogState] = useState<ShiftLog | null>(null);
  const [ref, setRefState] = useState<RefState>({ status: "idle", data: null, error: null });
  const [summary, setSummary] = useState<ClosedShift | null>(null);
  const [offline, setOfflineState] = useState(false);
  const [queue, setQueue] = useState<QueueState>({ pending: 0, otherPending: 0, oldestAt: null, lastSentAt: null, rejected: 0 });
  const [flash, setFlash] = useState<Flash | null>(null);
  const [lastCard, setLastCard] = useState<LastCard | null>(null);
  /** Đang hỏi kết thúc chuyến trên màn quét; "close" = xong thì sang kết ca. */
  const [endAsk, setEndAsk] = useState<null | "trip" | "close">(null);
  const [devFlags, setDevFlags] = useState<DevFlags>({ holdResult: false, paperOut: false, reverseWarn: false, codeHint: false });

  const tokensRef = useRef<AuthTokens | null>(null);
  const authRef = useRef<PosAuth | null>(null);
  const logRef = useRef<ShiftLog | null>(null);
  const shiftRef = useRef<PosShift | null>(null);
  const refRef = useRef<RefBundle | null>(null);
  const offlineRef = useRef(false);
  const chainRef = useRef<EventChain | null>(null);
  const randomRef = useRef<RandomBytes>(createRandom(`${Date.now()}|${Math.random()}|${Math.random()}`));
  const lastSentRef = useRef<number | null>(null);
  const rejectedRef = useRef(0);
  const persist = useRef(serial()).current;
  const lostRef = useRef<(message: string) => void>(() => {});

  const mode: "mock" | "real" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";
  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080",
        mode,
        client: "pos",
        getTokens: () => tokensRef.current,
        onTokensUpdated: (res) => {
          tokensRef.current = { access_token: res.access_token, refresh_token: res.refresh_token };
          setSession(res.session);
          if (authRef.current) {
            authRef.current = { ...authRef.current, tokens: tokensRef.current, session: res.session };
            void saveAuth(authRef.current);
          }
        },
        onSessionInvalid: (err) =>
          lostRef.current(
            err.problem.code === "SESSION_REVOKED"
              ? "Phiên đăng nhập đã bị thu hồi. Đăng nhập lại."
              : "Phiên đăng nhập đã hết hạn. Đăng nhập lại.",
          ),
      }),
    [mode],
  );

  /** Gọi API của ca: máy bị thu hồi thì về đăng nhập. */
  const guard = useCallback(async <T,>(call: Promise<T>): Promise<T> => {
    try {
      return await call;
    } catch (err) {
      if (errorCode(err) === "DEVICE_REVOKED") lostRef.current("Máy này đã bị thu hồi. Liên hệ IT đơn vị.");
      throw err;
    }
  }, []);

  const setOffline = useCallback((v: boolean) => {
    offlineRef.current = v;
    setOfflineState(v);
  }, []);

  const setShift = useCallback(
    (s: PosShift | null) => {
      shiftRef.current = s;
      setShiftState(s);
      const userId = authRef.current?.session.user_id;
      void persist(() => (s ? writeJson(kv, KEY_SHIFT, { userId, shift: s }) : delLong(kv, KEY_SHIFT)));
    },
    [persist],
  );

  const setLog = useCallback(
    (next: ShiftLog | null) => {
      logRef.current = next;
      setLogState(next);
      return persist(() => (next ? writeJson(kv, KEY_LOG, next) : delLong(kv, KEY_LOG)));
    },
    [persist],
  );

  const updateLog = useCallback(
    (fn: (l: ShiftLog) => ShiftLog) => (logRef.current ? setLog(fn(logRef.current)) : Promise.resolve()),
    [setLog],
  );

  const syncQueueState = useCallback(() => {
    const chain = chainRef.current;
    if (!chain) return;
    const mine = chain.pending();
    setQueue({
      pending: mine.length,
      otherPending: chain.pendingAll() - mine.length,
      oldestAt: mine[0]?.at ?? null,
      lastSentAt: lastSentRef.current,
      rejected: rejectedRef.current,
    });
  }, []);

  if (!chainRef.current) {
    chainRef.current = new EventChain({
      kv,
      send: (events) => api.syncPosEvents(events),
      onChange: () => syncQueueState(),
      onAck: async (entry, ack) => {
        lastSentRef.current = Date.now();
        const accepted = ack.status !== "REJECTED" && (!ack.scan || ack.scan.result === "GREEN");
        if (ack.status === "REJECTED") rejectedRef.current += 1;
        if (logRef.current?.unconfirmed[entry.eventId]) await updateLog((l) => confirmEvent(l, entry.eventId, accepted));
      },
    });
  }
  const chain = chainRef.current;

  /** Rời phiên: xóa token và khóa, giữ hàng đợi và sổ ca trên máy. */
  const leave = useCallback(
    async (message: string | null) => {
      tokensRef.current = null;
      authRef.current = null;
      chain.unbind();
      shiftRef.current = null;
      logRef.current = null;
      refRef.current = null;
      setSession(null);
      setShiftState(null);
      setLogState(null);
      setRefState({ status: "idle", data: null, error: null });
      setSummary(null);
      setFlash(null);
      setLastCard(null);
      setEndAsk(null);
      setOffline(false);
      setNotice(message);
      await clearAuth();
    },
    [chain, setOffline],
  );
  lostRef.current = (message) => void leave(message);

  const flush = useCallback(async () => {
    const res = await chain.flush();
    syncQueueState();
    if (res.ok) {
      if (res.sent) setOffline(false);
    } else if (res.error) {
      const code = errorCode(res.error);
      if (code === "DEVICE_REVOKED") lostRef.current("Máy này đã bị thu hồi. Liên hệ IT đơn vị.");
      else if (!tokensRef.current) return res;
      else setOffline(true);
    }
    return res;
  }, [chain, setOffline, syncQueueState]);

  /** Nạp phần đã lưu trên máy của người đang đăng nhập. */
  const loadLocal = useCallback(async (userId: string) => {
    const [saved, savedLog, savedSummary] = await Promise.all([
      readJson<{ userId: string; shift: PosShift }>(kv, KEY_SHIFT),
      readJson<ShiftLog>(kv, KEY_LOG),
      readJson<{ userId: string; summary: ClosedShift }>(kv, KEY_SUMMARY),
    ]);
    if (savedSummary?.userId === userId) setSummary(savedSummary.summary);
    if (saved?.userId !== userId) return null;
    shiftRef.current = saved.shift;
    setShiftState(saved.shift);
    logRef.current = savedLog?.shiftId === saved.shift.id ? savedLog : newLog(saved.shift.id, false);
    setLogState(logRef.current);
    return saved.shift;
  }, []);

  /** Hỏi server ca và chuyến đang chạy; không có mạng thì dùng bản trên máy. */
  const refreshCurrentShift = useCallback(async () => {
    const cur = await api.getCurrentPosShift();
    if (!cur.shift) {
      if (shiftRef.current) {
        setShift(null);
        await setLog(null);
      }
      return;
    }
    setShift(cur.shift);
    let next = logRef.current?.shiftId === cur.shift.id ? logRef.current : newLog(cur.shift.id, false);
    // Còn sự kiện chưa gửi thì server chưa biết hết, tin bản trên máy.
    if (!chain.pending().length) {
      if (cur.open_trip && next.trip?.id !== cur.open_trip.id) {
        const t = cur.open_trip;
        next = { ...logStartTrip(next, { id: t.id, direction: t.direction, startedAt: t.started_at }), complete: false };
      } else if (!cur.open_trip && next.trip) {
        next = logEndTrip(next);
      }
    }
    await setLog(next);
  }, [api, chain, setLog, setShift]);

  useEffect(() => {
    void (async () => {
      try {
        // Chữ ký ECDSA của Keystore có số ngẫu nhiên bên trong, dùng làm hạt giống.
        if (!(await getKeyInfo(POS_KEY_ALIAS))) await generateKeyPair(POS_KEY_ALIAS);
        const s = await sign(POS_KEY_ALIAS, `seed:${Date.now()}`);
        randomRef.current = createRandom(`${s.signatureBase64}|${Date.now()}|${Math.random()}`);
      } catch {
        // giữ hạt giống theo giờ máy
      }
      const [auth, dev] = await Promise.all([loadAuth(), loadDevice(), chain.load()]);
      setDevice(dev);
      if (auth) {
        authRef.current = auth;
        tokensRef.current = auth.tokens;
        await chain.bind(auth.session.user_id, auth.hmacKey);
        setSession(auth.session);
        const local = await loadLocal(auth.session.user_id);
        const refresh = refreshCurrentShift().catch((err) => {
          if (errorCode(err) === "NETWORK_ERROR" || errorCode(err) === "TIMEOUT_ERROR") setOffline(true);
        });
        if (!local) await refresh;
      }
      syncQueueState();
      setHydrated(true);
    })();
  }, []);

  // Gửi lại hàng đợi, hoặc dò mạng khi đang mất mạng.
  useEffect(() => {
    if (!session) return;
    const tick = () => {
      if (chain.pending().length) void flush();
      else if (offlineRef.current) {
        void api.health().then(
          () => setOffline(false),
          () => {},
        );
      }
    };
    const timer = setInterval(tick, RETRY_EVERY_MS);
    const sub = AppState.addEventListener("change", (s) => s === "active" && tick());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [session, api, chain, flush, setOffline]);

  const newId = useCallback(() => uuid7(randomRef.current), []);

  const buildDeviceProof = useCallback(async (): Promise<DeviceProof> => {
    const info = (await getKeyInfo(POS_KEY_ALIAS)) ?? (await generateKeyPair(POS_KEY_ALIAS));
    const ch = await api.createPosDeviceChallenge(info.publicKeyPem);
    const sig = await sign(POS_KEY_ALIAS, ch.nonce);
    return { public_key: info.publicKeyPem, challenge_id: ch.challenge_id, signature: sig.signatureBase64 };
  }, [api]);

  const applyActiveLogin = useCallback(
    async (res: Extract<PosLoginResult, { device_status: "ACTIVE" }>) => {
      const auth: PosAuth = {
        tokens: { access_token: res.access_token, refresh_token: res.refresh_token },
        session: res.session,
        hmacKey: res.hmac_key,
        cccdHashKey: res.cccd_hash_key,
      };
      authRef.current = auth;
      tokensRef.current = auth.tokens;
      await Promise.all([saveAuth(auth), saveDevice(res.device)]);
      await chain.bind(res.session.user_id, res.hmac_key, res.event_chain);
      await loadLocal(res.session.user_id);
      await refreshCurrentShift().catch(() => {});
      setDevice(res.device);
      setDeviceStatus(null);
      setNotice(null);
      setSession(res.session);
      syncQueueState();
      void flush();
    },
    [chain, loadLocal, refreshCurrentShift, syncQueueState, flush],
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout("pos");
    } catch {
      // mất mạng vẫn đăng xuất được trên máy
    }
    // Phiếu kết ca chỉ bỏ khi chủ động đăng xuất; hết phiên thì đăng nhập lại vẫn còn.
    await delLong(kv, KEY_SUMMARY);
    await leave(null);
  }, [api, leave]);

  const loadRef = useCallback(
    async (assignment: ShiftAssignment) => {
      setRefState((r) => ({ status: "loading", data: r.data?.assignmentId === assignment.id ? r.data : null, error: null }));
      try {
        const data = await loadReference(api, assignment);
        refRef.current = data;
        setRefState({ status: "ok", data, error: null });
      } catch (err) {
        refRef.current = refRef.current?.assignmentId === assignment.id ? refRef.current : null;
        setRefState({ status: "error", data: refRef.current, error: formatPosError(err) });
      }
    },
    [api],
  );

  useEffect(() => {
    if (shift && refRef.current?.assignmentId !== shift.assignment.id) void loadRef(shift.assignment);
  }, [shift, loadRef]);

  // Có mạng lại thì tải lại phần chưa tải được.
  useEffect(() => {
    if (!offline && shiftRef.current && !refRef.current) void loadRef(shiftRef.current.assignment);
  }, [offline, loadRef]);

  const openShift = useCallback(
    async (assignment: ShiftAssignment) => {
      const opened = await guard(api.openPosShift({ assignment_id: assignment.id, device_time: Date.now() }));
      await setLog(newLog(opened.id, true));
      setSummary(null);
      await delLong(kv, KEY_SUMMARY);
      setShift(opened);
    },
    [api, guard, setLog, setShift],
  );

  const appendEvent = useCallback(
    async (body: Record<string, unknown>) => {
      const s = shiftRef.current;
      if (!s) throw new Error("Chưa mở ca.");
      const eventId = (body.event_id as string | undefined) ?? newId();
      await chain.append({ ...body, shift_id: s.id, event_id: eventId });
      return eventId;
    },
    [chain, newId],
  );

  const startTrip = useCallback(
    async (direction: Direction) => {
      const id = newId();
      await appendEvent({ kind: "TRIP_START", trip_id: id, direction });
      await updateLog((l) => logStartTrip(l, { id, direction, startedAt: new Date().toISOString() }));
      setLastCard(null);
      void flush();
    },
    [appendEvent, updateLog, flush, newId],
  );

  const endTrip = useCallback(
    async (incident: boolean) => {
      const trip = logRef.current?.trip;
      if (!trip) return;
      await appendEvent({ kind: "TRIP_END", trip_id: trip.id, incident, auto_closed: false });
      await updateLog(logEndTrip);
      setLastCard(null);
      setDevFlags((f) => ({ ...f, reverseWarn: false }));
      void flush();
    },
    [appendEvent, updateLog, flush],
  );

  const moveStopBy = useCallback(
    (delta: number) => {
      const trip = logRef.current?.trip;
      if (!trip) return;
      const length = refRef.current?.stops[trip.direction].length ?? 0;
      const stopIndex = moveStop(length, trip.stopIndex, delta);
      void updateLog((l) => (l.trip ? { ...l, trip: { ...l.trip, stopIndex, adjusted: true } } : l));
    },
    [updateLog],
  );

  /** Ghi một lượt. `eventId` truyền vào khi ghi lại phần còn thiếu của một đợt bán. */
  const submit = useCallback(
    async (subject: ScanSubject, opts: { eventId?: string; birthYear?: number } = {}): Promise<Outcome> => {
      const trip = logRef.current?.trip;
      if (!shiftRef.current || !trip) throw new Error("Chưa bắt đầu chuyến.");
      const method = subject.method;
      const key = subjectKey(subject);
      const isOffline = offlineRef.current;
      const data = refRef.current;

      // Mất mạng: máy tự kiểm danh sách chặn, tuổi và lượt trùng.
      if (isOffline) {
        const [type, matchKey] =
          subject.method === "NFC" ? ["CARD", subject.card_uid] : subject.method === "QR" ? ["USER", qrAccount(subject.qr)] : [null, null];
        const blocked = data?.blacklist?.find((b) => b.target_type === type && b.match_key === matchKey);
        if (blocked) return localOutcome({ method, color: "RED", code: blocked.reason === "DEBT" ? "IN_DEBT" : "BLOCKED" });
        const minAge = Number(data?.policy?.ELDERLY_MIN_AGE);
        if (subject.method === "CCCD" && minAge && ageFromBirthYear(subject.birth_year) < minAge) {
          return localOutcome({ method, color: "RED", code: "AGE_NOT_ELIGIBLE" });
        }
        const seenAt = key ? trip.subjects[key] : undefined;
        if (seenAt) return localOutcome({ method, color: "YELLOW", code: "ALREADY_SCANNED", previousAt: seenAt });
      }

      const eventId = opts.eventId ?? newId();
      const stops = data?.stops[trip.direction];
      await appendEvent({
        event_id: eventId,
        kind: "SCAN",
        tap: "ON",
        trip_id: trip.id,
        lat: null,
        lng: null,
        stop_seq: stops?.[trip.stopIndex]?.seq ?? null,
        stop_source: trip.adjusted ? "MANUAL" : null,
        mode: isOffline ? "OFFLINE" : "ONLINE",
        pos_result: isOffline || method === "CASH" ? "GREEN" : null,
        ...subject,
      });

      const sending = flush();
      let ack: Ack | null = null;
      let pending: Outcome["pending"] = "offline";
      if (!isOffline) {
        const done = await Promise.race([sending, sleep(SHOW_LOCAL_AFTER_MS)]);
        ack = chain.ackOf(eventId);
        if (!ack) pending = done && !done.ok ? "offline" : "waiting";
      }

      let outcome: Outcome;
      if (!ack) {
        outcome = localOutcome({ method, color: "GREEN", code: "OK", eventId, pending, fare: subject.method === "CASH" ? subject.cash_amount : null });
      } else if (ack.status === "REJECTED") {
        outcome = localOutcome({ method, color: "RED", code: "REJECTED", eventId, rejectCode: ack.reject_code });
      } else if (ack.scan) {
        outcome = fromServer(ack.scan);
      } else {
        outcome = localOutcome({ method, color: "GREEN", code: "OK", eventId });
      }

      if (outcome.color === "GREEN") {
        const cash = subject.method === "CASH" ? subject.cash_amount : 0;
        await updateLog((l) => {
          const next = countEvent(l, eventId, { method, cash, tripId: trip.id }, !!ack);
          if (!key || !next.trip) return next;
          return { ...next, trip: { ...next.trip, subjects: { ...next.trip.subjects, [key]: Date.now() } } };
        });
        // Ack tới trong lúc đang ghi sổ
        const late = !ack && chain.ackOf(eventId);
        if (late) await updateLog((l) => confirmEvent(l, eventId, late.status !== "REJECTED" && late.scan?.result !== "RED"));
      }
      return outcome;
    },
    [appendEvent, chain, flush, newId, updateLog],
  );

  const show = useCallback((f: Flash, card = true) => {
    playResult(f.outcome.color);
    setFlash(f);
    if (card) setLastCard({ outcome: f.outcome, at: Date.now() });
  }, []);

  /** Một chuỗi đọc từ camera: CCCD, mã trẻ em hoặc mã vé. */
  const scanText = useCallback(
    async (raw: string) => {
      const code = classifyCode(raw);
      if (code.type === "CCCD") {
        const key = authRef.current?.cccdHashKey;
        if (!key) throw new Error("Máy chưa có khóa băm CCCD, hãy đăng nhập lại.");
        const outcome = await submit({ method: "CCCD", cccd_hash: cccdHash(key, code.number), birth_year: code.birthYear });
        show({ outcome, age: ageFromBirthYear(code.birthYear) });
      } else {
        const outcome = await submit(code.type === "CHILD" ? { method: "CHILD_QR", qr: code.qr } : { method: "QR", qr: code.qr });
        show({ outcome });
      }
    },
    [submit, show],
  );

  const tapCard = useCallback(async (cardUid: string) => show({ outcome: await submit({ method: "NFC", card_uid: cardUid }) }), [submit, show]);

  const newReceipt = useCallback(async () => {
    const routeRef = shiftRef.current?.assignment.route.ref ?? "";
    return { eventId: newId(), receipt: receiptNo(routeRef, await nextReceiptNumber()) };
  }, [newId]);

  const closeShift = useCallback(async () => {
    const s = shiftRef.current;
    if (!s) return;
    await flush();
    try {
      const res = await guard(api.closePosShift(s.id, { last_seq: chain.lastSeq, pending_count: chain.pending().length }));
      const closed = { ...res, duty: s.assignment.duty };
      await writeJson(kv, KEY_SUMMARY, { userId: authRef.current?.session.user_id, summary: closed });
      setSummary(closed);
    } catch (err) {
      if (errorCode(err) !== "SHIFT_ALREADY_CLOSED") throw err;
    }
    setShift(null);
    await setLog(null);
    refRef.current = null;
    setRefState({ status: "idle", data: null, error: null });
    setLastCard(null);
  }, [api, chain, flush, guard, setLog, setShift]);

  return {
    api,
    mode,
    hydrated,
    session,
    device,
    deviceStatus,
    setDeviceStatus,
    notice,
    setNotice,
    shift,
    log,
    logRef,
    ref,
    loadRef,
    summary,
    offline,
    queue,
    flash,
    setFlash,
    lastCard,
    endAsk,
    setEndAsk,
    devFlags,
    setDevFlags,
    buildDeviceProof,
    applyActiveLogin,
    signOut,
    refreshCurrentShift,
    openShift,
    startTrip,
    endTrip,
    moveStopBy,
    submit,
    show,
    scanText,
    tapCard,
    newReceipt,
    updateLog,
    closeShift,
    flush,
  };
}

const PosCtx = createContext<ReturnType<typeof usePosState> | null>(null);

export function PosApiProvider({ children }: { children: React.ReactNode }) {
  const value = usePosState();
  return <PosCtx.Provider value={value}>{children}</PosCtx.Provider>;
}

export function usePosApi() {
  const ctx = useContext(PosCtx);
  if (!ctx) throw new Error("Missing PosApiProvider");
  return ctx;
}
