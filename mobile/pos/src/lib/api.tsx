import * as Battery from "expo-battery";
import Constants from "expo-constants";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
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
import * as Location from "expo-location";
import * as Network from "expo-network";
import { askIfNeeded, askPermission } from "./askPermission";
import { EventChain } from "./chain";
import { CIRCUIT_DEFAULTS, CircuitBreaker } from "./circuitBreaker";
import { classifyCode } from "./codes";
import { checkHealth, isOsOffline, probeHealth } from "./connectivity";
import { migrateDb } from "./db";
import { openExpoSqliteDb } from "./expoDb";
import { buildDeviceStatusReport, DEVICE_SUSPENDED_MESSAGE, isDeviceSuspendedError, safeReadBatteryLevel } from "./deviceStatus";
import { ageFromBirthYear } from "./format";
import { detectReverseDirection, findNearestStop, resumeStop, type GeoPoint, type GeoStop } from "./gps";
import { cccdHash } from "./hmac";
import { delLong, readJson, serial, writeJson } from "./kv";
import type { Outcome } from "./outcome";
import { createExitSignalMonitor, EXIT_POLL_MS, type ExitBannerState } from "./exitSignals";
import { createPickupMonitor, PICKUP_POLL_MS, type PickupStop } from "./pickups";
import { loadReference, type RefBundle } from "./reference";
import { drainQueue, retryDelayMs } from "./revokedSync";
import { warmUpQrVerify } from "./qrVerify";
import { receiptNo, type SalePlan } from "./sale";
import { submitScan } from "./scanFlow";
import { isTripExpired, type ShiftLog } from "./shiftLog";
import { createSos, type SosState } from "./sos";
import { playExitSignal, playResult } from "./sound";
import { PosSqliteStore } from "./sqliteStore";
import {
  clearAuth,
  kv,
  loadAuth,
  loadChainKey,
  loadDevice,
  nextReceiptNumber,
  saveAuth,
  saveChainKey,
  saveDevice,
  type DeviceLabel,
  type PosAuth,
} from "./storage";
import { moveStop, stopView } from "./stops";
import { createRandom, uuid7, type RandomBytes } from "./uuid7";
import { createDevSimulatedBusPosition, freshPosition, startVehicleGpsSender, wantsVehiclePosition, type GpsFix } from "./vehicleGps";

const POS_KEY_ALIAS = "ticketbus_pos_device_key";
const TRIP_KEEP_AWAKE_TAG = "pos-active-trip";
const STATUS_REPORT_MS = 60_000;
const HEALTH_EVERY_MS = CIRCUIT_DEFAULTS.healthIntervalMs;
const REF_REFRESH_EVERY_MS = 60_000;
/** Nhắc chạy ngược chiều lặp lại tới khi kết thúc chuyến. */
const REVERSE_REMIND_MS = 6_000;
const KEY_SUMMARY = "tb_pos_summary";
const KEY_SOS = "tb_pos_sos";
/** Gửi lại hoặc hỏi trạng thái SOS. */
const SOS_EVERY_MS = 5_000;
/** Máy đứng yên không gọi API nào, nên phải tự hỏi server để biết vừa bị thu hồi. */
const SESSION_CHECK_MS = 5_000;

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
  codeHint: boolean;
  /** Gửi vị trí xe giả theo trạm thay cho GPS. */
  fakeBus: boolean;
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
  if (isDeviceSuspendedError(err)) return DEVICE_SUSPENDED_MESSAGE;
  if (err instanceof ApiError) {
    if (err.problem.code === "NETWORK_ERROR" || err.problem.code === "TIMEOUT_ERROR") {
      return "Mất kết nối mạng. Kiểm tra Wi-Fi hoặc 4G rồi thử lại.";
    }
    if (err.problem.status >= 500) return "Máy chủ đang lỗi. Thử lại sau ít phút.";
    return err.problem.detail || err.problem.title || "Đã có lỗi xảy ra.";
  }
  return err instanceof Error ? err.message : "Đã có lỗi xảy ra.";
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
  /** Dải "N khách xuống", hiện ở mọi màn. */
  const [exitBanner, setExitBanner] = useState<ExitBannerState | null>(null);
  /** Trạm phía trước có khách báo xe đón, gần nhất đứng đầu. */
  const [pickups, setPickups] = useState<PickupStop[]>([]);
  const [lastCard, setLastCard] = useState<LastCard | null>(null);
  /** Đang hỏi kết thúc chuyến trên màn quét; "close" = xong thì sang kết ca. */
  const [endAsk, setEndAsk] = useState<null | "trip" | "close">(null);
  const [devFlags, setDevFlags] = useState<DevFlags>({ holdResult: false, paperOut: false, codeHint: false, fakeBus: false });
  /** Xe đã rời trạm cuối chạy ngược chiều mà chưa kết thúc chuyến (B8). */
  const [reverseWarn, setReverseWarn] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  /** Gửi nốt hàng đợi khi chưa đăng nhập (máy đã thu hồi). */
  const [drainState, setDrainState] = useState<null | "sending" | "done">(null);
  /** Tăng mỗi lần có mạng lại, để thử gửi ngay. */
  const [reconnects, setReconnects] = useState(0);

  const tokensRef = useRef<AuthTokens | null>(null);
  const authRef = useRef<PosAuth | null>(null);
  const logRef = useRef<ShiftLog | null>(null);
  const shiftRef = useRef<PosShift | null>(null);
  const refRef = useRef<RefBundle | null>(null);
  const offlineRef = useRef(false);
  const breakerRef = useRef(new CircuitBreaker(CIRCUIT_DEFAULTS));
  const storeRef = useRef<PosSqliteStore | null>(null);
  const gpsRef = useRef<GeoPoint | null>(null);
  /** Lần đo GPS gần nhất, để gửi vị trí xe. */
  const fixRef = useRef<GpsFix | null>(null);
  const chainRef = useRef<EventChain | null>(null);
  const randomRef = useRef<RandomBytes>(createRandom(`${Date.now()}|${Math.random()}|${Math.random()}`));
  const lastSentRef = useRef<number | null>(null);
  const rejectedRef = useRef(0);
  const persist = useRef(serial()).current;
  const autoClosingTripIdRef = useRef<string | null>(null);
  /** Số lần kiểm máy chủ hỏng liên tiếp khi đang Online; tách khỏi bộ đếm lượt quét. */
  const healthFailsRef = useRef(0);
  const lostRef = useRef<(message: string) => void>(() => {});

  const mode: "mock" | "real" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";
  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080",
        mode,
        client: "pos",
        appVersion: Constants.expoConfig?.version,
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

  /** Gọi API của ca: máy bị thu hồi hoặc tạm khóa thì về đăng nhập, giữ nguyên khóa máy và hàng đợi. */
  const guard = useCallback(async <T,>(call: Promise<T>): Promise<T> => {
    try {
      return await call;
    } catch (err) {
      if (isDeviceSuspendedError(err)) lostRef.current(DEVICE_SUSPENDED_MESSAGE);
      else if (errorCode(err) === "DEVICE_REVOKED") lostRef.current("Máy này đã bị thu hồi. Liên hệ IT đơn vị.");
      throw err;
    }
  }, []);

  const setOffline = useCallback((v: boolean) => {
    offlineRef.current = v;
    setOfflineState(v);
  }, []);

  const recordNetFailure = useCallback(() => {
    breakerRef.current.onFailure();
    if (breakerRef.current.isOffline) setOffline(true);
  }, [setOffline]);

  const recordNetSuccess = useCallback(() => {
    breakerRef.current.onSuccess();
    if (!breakerRef.current.isOffline) setOffline(false);
  }, [setOffline]);

  const db = useCallback(() => {
    if (!storeRef.current) throw new Error("Chưa mở được dữ liệu trên máy.");
    return storeRef.current;
  }, []);

  const setLogNow = useCallback((next: ShiftLog | null) => {
    logRef.current = next;
    setLogState(next);
  }, []);

  /** Dựng lại sổ ca từ SQLite; xếp hàng sau các lần ghi trước đó. */
  const refreshLog = useCallback(
    () =>
      persist(async () => {
        const id = shiftRef.current?.id;
        if (!id) return;
        const next = await db().buildShiftLog(id);
        if (shiftRef.current?.id === id) setLogNow(next);
      }),
    [db, persist, setLogNow],
  );

  const setShift = useCallback(
    async (next: PosShift, complete: boolean) => {
      await db().saveShift(next, authRef.current!.session.user_id, complete);
      shiftRef.current = next;
      setShiftState(next);
    },
    [db],
  );

  /** Ca đã đóng: bỏ khỏi máy, sự kiện chưa gửi vẫn giữ. */
  const dropShift = useCallback(async () => {
    const id = shiftRef.current?.id;
    shiftRef.current = null;
    setShiftState(null);
    setLogNow(null);
    if (id) await db().clearShift(id);
  }, [db, setLogNow]);

  const saveSale = useCallback(
    (sale: SalePlan | null) => {
      const log = logRef.current;
      if (!log) return Promise.resolve();
      setLogNow({ ...log, sale });
      return persist(() => db().saveSale(log.shiftId, sale));
    },
    [db, persist, setLogNow],
  );

  /** Lần đổi trạm gần nhất. `byHand`: chuyến này đã có lần chỉnh tay, từ đó GPS chỉ tiến khi chắc chắn. */
  const stopChangeRef = useRef({ tripId: "", at: 0, byHand: false });
  const setStop = useCallback(
    (stopIndex: number, adjusted: boolean) => {
      const log = logRef.current;
      if (!log?.trip) return;
      const tripId = log.trip.id;
      const last = stopChangeRef.current;
      stopChangeRef.current = { tripId, at: Date.now(), byHand: adjusted || (last.tripId === tripId && last.byHand) };
      setLogNow({ ...log, trip: { ...log.trip, stopIndex, adjusted } });
      void persist(() => db().setTripStop(tripId, stopIndex, adjusted));
    },
    [db, persist, setLogNow],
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
      send: (events) => api.syncPosEvents(events),
      onChange: () => syncQueueState(),
      onAck: async (_entry, ack) => {
        lastSentRef.current = Date.now();
        if (ack.status === "REJECTED") rejectedRef.current += 1;
        await refreshLog();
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
      setDrainState(null);
      setNotice(message);
      syncQueueState();
      await clearAuth();
    },
    [chain, syncQueueState],
  );
  lostRef.current = (message) => void leave(message);

  const flush = useCallback(async () => {
    const res = await chain.flush();
    syncQueueState();
    if (res.ok) {
      if (res.sent) recordNetSuccess();
    } else if (res.error) {
      const code = errorCode(res.error);
      if (isDeviceSuspendedError(res.error)) lostRef.current(DEVICE_SUSPENDED_MESSAGE);
      else if (code === "DEVICE_REVOKED") lostRef.current("Máy này đã bị thu hồi. Liên hệ IT đơn vị.");
      else if (!tokensRef.current) return res;
      else recordNetFailure();
    }
    return res;
  }, [chain, recordNetFailure, recordNetSuccess, syncQueueState]);

  /** Nạp phần đã lưu trên máy của người đang đăng nhập; chạy được khi mất mạng. */
  const loadLocal = useCallback(
    async (userId: string) => {
      const savedSummary = await readJson<{ userId: string; summary: ClosedShift }>(kv, KEY_SUMMARY);
      if (savedSummary?.userId === userId) setSummary(savedSummary.summary);
      const saved = await db().getShift();
      if (saved?.userId !== userId) return null;
      shiftRef.current = saved.shift;
      setShiftState(saved.shift);
      await refreshLog();
      const local = await db().loadRefBundle(saved.shift.assignment);
      if (local) {
        refRef.current = local;
        setRefState({ status: "ok", data: local, error: null });
      }
      return saved.shift;
    },
    [db, refreshLog],
  );

  /** Hỏi server ca và chuyến đang chạy; không có mạng thì dùng bản trên máy. */
  const refreshCurrentShift = useCallback(async () => {
    const cur = await guard(api.getCurrentPosShift());
    if (!cur.shift) {
      if (shiftRef.current) await dropShift();
      return;
    }
    await setShift(cur.shift, false);
    // Còn sự kiện chưa gửi thì server chưa biết hết, tin bản trên máy.
    if (!chain.pending().length) await db().adoptServerTrip(cur.shift.id, cur.open_trip);
    await refreshLog();
  }, [api, chain, db, dropShift, guard, refreshLog, setShift]);

  const newId = useCallback(() => uuid7(randomRef.current), []);

  const appendEvent = useCallback(
    async (body: Record<string, unknown>, metaOpts?: { subjectKey?: string | null; sendState?: "SENDING" | "QUEUED" }) => {
      const s = shiftRef.current;
      if (!s) throw new Error("Chưa mở ca.");
      const eventId = (body.event_id as string | undefined) ?? newId();
      await chain.append({ ...body, shift_id: s.id, event_id: eventId }, Date.now(), metaOpts);
      return eventId;
    },
    [chain, newId],
  );

  /** Tự đóng chuyến sau 3 giờ (cả khi offline hoặc mở lại app), giữ nguyên chuỗi seq/HMAC. */
  const autoCloseIfExpired = useCallback(async (): Promise<boolean> => {
    const trip = logRef.current?.trip;
    if (!trip || !shiftRef.current || !isTripExpired(trip, Date.now())) return false;
    if (autoClosingTripIdRef.current === trip.id) return true;
    autoClosingTripIdRef.current = trip.id;
    try {
      if (logRef.current?.trip?.id !== trip.id) return false;
      await appendEvent({ kind: "TRIP_END", trip_id: trip.id, incident: false, auto_closed: true });
      await refreshLog();
      setLastCard(null);
      setReverseWarn(false);
      setNotice("Chuyến trước đã tự đóng sau 3 giờ. Hãy bắt đầu chuyến mới.");
      void flush();
      return true;
    } finally {
      if (autoClosingTripIdRef.current === trip.id) autoClosingTripIdRef.current = null;
    }
  }, [appendEvent, refreshLog, flush]);

  const booting = useRef(false);
  const boot = useCallback(async () => {
    if (booting.current) return;
    booting.current = true;
    setBootError(null);
    try {
      try {
        // Chữ ký ECDSA của Keystore có số ngẫu nhiên bên trong, dùng làm hạt giống.
        if (!(await getKeyInfo(POS_KEY_ALIAS))) await generateKeyPair(POS_KEY_ALIAS);
        const s = await sign(POS_KEY_ALIAS, `seed:${Date.now()}`);
        randomRef.current = createRandom(`${s.signatureBase64}|${Date.now()}|${Math.random()}`);
      } catch {
        // giữ hạt giống theo giờ máy
      }
      // Không mở được SQLite thì dừng ở màn lỗi: chạy tiếp bằng kho khác sẽ dùng lại seq, rẽ nhánh chuỗi.
      if (!storeRef.current) {
        const sqlite = await openExpoSqliteDb("ticketbus_pos.db");
        await migrateDb(sqlite);
        storeRef.current = new PosSqliteStore(sqlite);
        chain.attachStore(storeRef.current);
      }
      // Trước mọi thứ, kể cả khi chưa đăng nhập: lượt chờ của bản cũ phải vào SQLite.
      await db().migrateFromSecureStore(kv);
      await chain.load();
      const [auth, dev, chainKey] = await Promise.all([loadAuth(), loadDevice(), loadChainKey()]);
      const key = chainKey ?? auth?.hmacKey;
      if (key) chain.setKey(key);
      setDevice(dev);
      if (auth) {
        authRef.current = auth;
        tokensRef.current = auth.tokens;
        await chain.bind(auth.session.user_id, auth.hmacKey);
        setSession(auth.session);
        const local = await loadLocal(auth.session.user_id);
        await autoCloseIfExpired().catch(() => {});
        const refresh = refreshCurrentShift()
          .then(() => autoCloseIfExpired().catch(() => {}))
          .catch((err) => {
            if (errorCode(err) === "NETWORK_ERROR" || errorCode(err) === "TIMEOUT_ERROR") {
              breakerRef.current.onOsOffline();
              setOffline(true);
            }
          });
        if (!local) await refresh;
      }
      syncQueueState();
      setHydrated(true);
    } catch {
      setBootError("Không mở được dữ liệu trên máy. Thử lại; nếu vẫn lỗi, báo IT đơn vị.");
    } finally {
      booting.current = false;
    }
  }, [autoCloseIfExpired, chain, db, loadLocal, refreshCurrentShift, setOffline, syncQueueState]);

  useEffect(() => {
    const warm = setTimeout(warmUpQrVerify, 0);
    void boot();
    return () => clearTimeout(warm);
  }, []);

  // Gửi lại hàng đợi, kiểm tra mạng định kỳ (kể cả khi chưa có lượt quét) và tự đóng chuyến quá 3 giờ.
  useEffect(() => {
    if (!session) return;
    const checkNetwork = (state: Network.NetworkState) => {
      if (isOsOffline(state)) {
        breakerRef.current.onOsOffline();
        setOffline(true);
      } else if (!offlineRef.current && state.isInternetReachable === false) {
        void checkHealth(breakerRef.current, () => api.health()).then((ok) => {
          if (!ok) {
            breakerRef.current.onOsOffline();
            setOffline(true);
          }
        });
      }
    };
    const tick = () => {
      void autoCloseIfExpired().catch(() => {});
      void Network.getNetworkStateAsync().then(checkNetwork, () => {});
      if (chain.pending().length) void flush();
      if (offlineRef.current) {
        void checkHealth(breakerRef.current, () => api.health()).then(() => setOffline(breakerRef.current.isOffline));
      } else {
        // Không có lượt quét vẫn kiểm sức khỏe máy chủ để phát hiện tắt Wi-Fi/4G khi listener không báo.
        void checkHealth(breakerRef.current, () => api.health()).then((ok) => {
          healthFailsRef.current = ok ? 0 : healthFailsRef.current + 1;
          if (healthFailsRef.current >= CIRCUIT_DEFAULTS.failureThreshold) {
            healthFailsRef.current = 0;
            breakerRef.current.onOsOffline();
            setOffline(true);
          }
        });
      }
    };
    const timer = setInterval(tick, HEALTH_EVERY_MS);
    const sub = AppState.addEventListener("change", (s) => s === "active" && tick());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [session, api, autoCloseIfExpired, chain, flush, setOffline]);

  // Báo tình trạng máy cho IT đơn vị: phiên bản, số lượt chờ gửi, blacklist_version, giờ máy và pin; không có tiền. Lỗi thì bỏ qua.
  useEffect(() => {
    if (!session) return;
    const report = () => {
      if (offlineRef.current) return;
      void (async () => {
        const versions = storeRef.current
          ? await storeRef.current.getRefVersions().catch(() => ({} as { BLACKLIST?: number }))
          : ({} as { BLACKLIST?: number });
        const payload = buildDeviceStatusReport({
          appVersion: Constants.expoConfig?.version ?? "?",
          pendingCount: chain.pendingAll(),
          blacklistVersion: versions.BLACKLIST,
          deviceTimeMs: Date.now(),
          batteryLevel: await safeReadBatteryLevel(() => Battery.getBatteryLevelAsync()),
        });
        await guard(api.reportPosDeviceStatus(payload));
      })().catch(() => {});
    };
    report();
    const timer = setInterval(report, STATUS_REPORT_MS);
    return () => clearInterval(timer);
  }, [session, api, chain, guard]);

  // Thu hồi máy hoặc phiên thì về đăng nhập ngay, không chờ tới thao tác kế tiếp hay lần mở lại app.
  useEffect(() => {
    if (!session) return;
    let busy = false;
    const check = () => {
      if (busy || offlineRef.current) return;
      busy = true;
      // guard xử lý máy bị thu hồi, client xử lý phiên bị thu hồi (401); lỗi mạng bỏ qua
      void guard(api.getCurrentPosShift())
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    const timer = setInterval(check, SESSION_CHECK_MS);
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [session, api, guard]);

  // Hệ điều hành báo mất mạng thì mở cầu dao ngay; có lại thì kiểm và gửi ngay.
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => {
    let connected = true;
    const onState = (state: Network.NetworkState) => {
      if (isOsOffline(state)) {
        connected = false;
        breakerRef.current.onOsOffline();
        setOffline(true);
      } else if (!isOsOffline(state) && !connected) {
        connected = true;
        setReconnects((n) => n + 1);
        void probeHealth({ breaker: breakerRef.current, health: () => api.health() }).then(() => setOffline(breakerRef.current.isOffline));
        if (chain.pending().length) void flushRef.current();
      } else if (!offlineRef.current && state.isInternetReachable === false) {
        void checkHealth(breakerRef.current, () => api.health()).then((ok) => {
          if (!ok) {
            connected = false;
            breakerRef.current.onOsOffline();
            setOffline(true);
          }
        });
      }
    };
    void Network.getNetworkStateAsync().then(onState, () => {});
    const sub = Network.addNetworkStateListener(onState);
    return () => sub.remove();
  }, [api, chain, setOffline]);

  // Theo dõi GPS khi đang có chuyến chạy; không có quyền hoặc không có GPS vẫn chỉnh trạm tay được.
  const activeTripId = log?.trip?.id ?? null;
  // Giữ màn sáng khi đang có chuyến; tắt khi hết chuyến hoặc rời phiên.
  useEffect(() => {
    if (!session || !activeTripId) return;
    void activateKeepAwakeAsync(TRIP_KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      void deactivateKeepAwake(TRIP_KEEP_AWAKE_TAG).catch(() => {});
    };
  }, [session, activeTripId]);

  useEffect(() => {
    setReverseWarn(false);
    if (!activeTripId) return;
    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    void (async () => {
      try {
        const { status } = await askPermission(() => askIfNeeded(Location.getForegroundPermissionsAsync, Location.requestForegroundPermissionsAsync));
        if (cancelled || status !== "granted") return;
        const watching = await Location.watchPositionAsync(
          // Balanced không bật chip GPS, chỉ đoán theo Wi-Fi và trạm phát sóng: không đủ để biết xe tới trạm nào
          { accuracy: Location.Accuracy.High, timeInterval: 5000, distanceInterval: 0, mayShowUserSettingsDialog: false },
          (loc) => {
            const { latitude: lat, longitude: lng } = loc.coords;
            gpsRef.current = { lat, lng };
            fixRef.current = { lat, lng, accuracy_m: loc.coords.accuracy ?? null, at: loc.timestamp };
            const trip = logRef.current?.trip;
            const rawStops = trip ? refRef.current?.stops[trip.direction] : undefined;
            if (!trip || !rawStops?.length) return;
            const geoStops = rawStops.filter((s): s is GeoStop => typeof s.lat === "number" && typeof s.lng === "number");
            if (!geoStops.length) return;
            const last = stopChangeRef.current;
            const careful = trip.adjusted || (last.tripId === trip.id && last.byHand);
            const idx = careful
              ? resumeStop(geoStops, { lat, lng, accuracy: loc.coords.accuracy ?? null }, trip.stopIndex, last.tripId === trip.id ? Date.now() - last.at : 0)
              : findNearestStop(geoStops, lat, lng, trip.stopIndex);
            if (idx !== null && idx !== trip.stopIndex) setStop(idx, false);
            if (detectReverseDirection(geoStops, lat, lng, trip.stopIndex)) setReverseWarn(true);
          },
        );
        if (cancelled) watching.remove();
        else subscription = watching;
      } catch {
        // Bỏ qua nếu thiết bị không có GPS
      }
    })();
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [activeTripId, setStop]);

  useEffect(() => {
    if (!reverseWarn) return;
    playResult("YELLOW");
    const t = setInterval(() => playResult("YELLOW"), REVERSE_REMIND_MS);
    return () => clearInterval(t);
  }, [reverseWarn]);

  // Gửi vị trí xe khi có mạng và đang trong chuyến (FE08); tách khỏi hàng đợi lượt quét
  const fakeBus = __DEV__ && devFlags.fakeBus;
  useEffect(() => {
    if (!session || !activeTripId) return;
    let simulated: ReturnType<typeof createDevSimulatedBusPosition> | null = null;
    const stop = startVehicleGpsSender({
      isOnline: () => !offlineRef.current,
      getTripContext: () => {
        const assignment = shiftRef.current?.assignment;
        const trip = logRef.current?.trip;
        if (!assignment || !trip || !wantsVehiclePosition(assignment.fare_mode, refRef.current?.exitMethods)) return null;
        return { trip_id: trip.id, vehicle_plate: assignment.vehicle_plate };
      },
      getPosition: async () => {
        const offsetMs = shiftRef.current?.clock_offset_ms ?? 0;
        if (__DEV__ && fakeBus) {
          const trip = logRef.current?.trip;
          const stops = trip ? (refRef.current?.stops[trip.direction] ?? []) : [];
          simulated ??= createDevSimulatedBusPosition(
            stops.slice(trip?.stopIndex ?? 0).filter((s): s is GeoStop => typeof s.lat === "number" && typeof s.lng === "number"),
          );
          const p = simulated();
          return p ? { ...p, recorded_at: new Date(Date.now() + offsetMs).toISOString() } : null;
        }
        return freshPosition(fixRef.current, Date.now(), offsetMs);
      },
      send: (payload) => api.sendVehiclePosition(payload),
    });
    return () => {
      stop();
      fixRef.current = null;
    };
  }, [session, activeTripId, api, fakeBus]);

  // Hỏi tín hiệu khách bấm xuống xe (FE13): 3 giây một lần khi có mạng, đang trong chuyến, tuyến bật APP
  const flashRef = useRef(flash);
  flashRef.current = flash;
  const exitMonitorRef = useRef<ReturnType<typeof createExitSignalMonitor> | null>(null);
  useEffect(() => {
    if (!session || !activeTripId) return;
    const monitor = createExitSignalMonitor({
      canPoll: () => !offlineRef.current && !!refRef.current?.exitMethods.includes("APP"),
      fetch: async () => (await api.listPosExitSignals(activeTripId)).items,
      fallbackStopName: () => {
        const trip = logRef.current?.trip;
        if (!trip) return null;
        return stopView(refRef.current?.stops[trip.direction] ?? [], trip.stopIndex).next?.name ?? null;
      },
      resultShowing: () => !!flashRef.current,
      beep: playExitSignal,
      onBanner: setExitBanner,
    });
    exitMonitorRef.current = monitor;
    void monitor.poll();
    const timer = setInterval(() => void monitor.poll(), EXIT_POLL_MS);
    return () => {
      clearInterval(timer);
      monitor.dispose();
      exitMonitorRef.current = null;
    };
  }, [session, activeTripId, api]);

  useEffect(() => {
    if (!flash) exitMonitorRef.current?.resultClosed();
  }, [flash]);

  // Hỏi số khách báo xe đón ở các trạm phía trước, mọi tuyến; mất mạng thì tự ẩn
  useEffect(() => {
    if (!session || !activeTripId) return;
    const here = () => {
      const trip = logRef.current?.trip;
      return trip ? (refRef.current?.stops[trip.direction]?.[trip.stopIndex]?.seq ?? null) : null;
    };
    const monitor = createPickupMonitor({
      stopSeq: () => (offlineRef.current ? null : here()),
      fetch: async (seq) => (await api.listPosPickups(activeTripId, seq)).items,
      onChange: setPickups,
    });
    void monitor.poll();
    const timer = setInterval(() => void monitor.poll(), PICKUP_POLL_MS);
    return () => {
      clearInterval(timer);
      monitor.dispose();
    };
  }, [session, activeTripId, api]);

  const buildDeviceProof = useCallback(async (): Promise<DeviceProof> => {
    const info = (await getKeyInfo(POS_KEY_ALIAS)) ?? (await generateKeyPair(POS_KEY_ALIAS));
    const ch = await api.createPosDeviceChallenge(info.publicKeyPem);
    const sig = await sign(POS_KEY_ALIAS, ch.nonce);
    return { public_key: info.publicKeyPem, challenge_id: ch.challenge_id, signature: sig.signatureBase64 };
  }, [api]);

  /** Khóa trong Keystore của máy, dùng chung cho POS và đầu đọc cửa ra. */
  const deviceKey = useMemo(
    () => ({
      publicKey: async () => ((await getKeyInfo(POS_KEY_ALIAS)) ?? (await generateKeyPair(POS_KEY_ALIAS))).publicKeyPem,
      sign: async (nonce: string) => (await sign(POS_KEY_ALIAS, nonce)).signatureBase64,
    }),
    [],
  );

  /** Lý do máy chưa đổi được thành đầu đọc cửa ra; null là đổi được. */
  const readerBlocker = useCallback(async (): Promise<string | null> => {
    if (authRef.current) return "Đăng xuất nhân viên trước khi đặt máy làm đầu đọc.";
    const waiting = chain.pendingAll();
    if (waiting) return `Máy còn ${waiting} lượt chưa gửi. Gửi hết rồi mới đổi thành đầu đọc được.`;
    if (await db().getShift()) return "Máy đang có ca chưa kết thúc. Kết ca rồi mới đổi thành đầu đọc được.";
    return null;
  }, [chain, db]);

  // Chưa đăng nhập mà còn lượt chờ: nếu máy đã bị thu hồi thì gửi nốt; không thì thử lại thưa dần.
  useEffect(() => {
    if (!hydrated || session || !chain.pendingAll()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let attempt = 0;
    const run = async () => {
      const res = await drainQueue({
        chain,
        requestToken: async () => api.createPosSyncToken(await buildDeviceProof()),
        send: (events, token) => api.syncPosEvents(events, { accessToken: token, timeoutMs: 15_000 }),
        onSending: () => !stopped && setDrainState("sending"),
      }).catch(() => "failed" as const);
      if (res === "done") {
        await db().purgeSentShifts().catch(() => {});
        syncQueueState();
        if (!stopped) setDrainState("done");
      } else if (!stopped) {
        setDrainState(null);
        timer = setTimeout(() => void run(), retryDelayMs(attempt++));
      }
    };
    void run();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [hydrated, session, reconnects, api, chain, db, buildDeviceProof, syncQueueState]);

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
      await Promise.all([saveAuth(auth), saveDevice(res.device), saveChainKey(res.hmac_key)]);
      setDrainState(null);
      await chain.bind(res.session.user_id, res.hmac_key, res.event_chain);
      await loadLocal(res.session.user_id);
      await autoCloseIfExpired().catch(() => {});
      await refreshCurrentShift().catch(() => {});
      await autoCloseIfExpired().catch(() => {});
      setDevice(res.device);
      setDeviceStatus(null);
      setNotice(null);
      setSession(res.session);
      syncQueueState();
      void flush();
    },
    [autoCloseIfExpired, chain, loadLocal, refreshCurrentShift, syncQueueState, flush],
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

  /** SQLite là nguồn duy nhất: tải về ghi vào đó rồi đọc lại. */
  const loadRef = useCallback(
    async (assignment: ShiftAssignment, incremental: boolean = false) => {
      try {
        if (!incremental) {
          const local = await db().loadRefBundle(assignment);
          if (local) refRef.current = local;
          else if (refRef.current?.assignmentId !== assignment.id) refRef.current = null;
          setRefState({ status: "loading", data: refRef.current, error: null });
        }
        const known = incremental ? await db().getRefVersions() : undefined;
        const data = await loadReference(api, assignment, Date.now(), known);
        if (data.rawItems) for (const item of data.rawItems) await db().applyReferenceItem(item, data.loadedAt);
        else await db().saveRoute(assignment, data);
        const saved = await db().loadRefBundle(assignment);
        if (!saved) throw new Error("Máy chủ chưa có giá vé và trạm của tuyến.");
        refRef.current = { ...saved, loadedAt: data.loadedAt };
        setRefState({ status: "ok", data: refRef.current, error: null });
      } catch (err) {
        if (!incremental) setRefState({ status: "error", data: refRef.current, error: formatPosError(err) });
      }
    },
    [api, db],
  );

  // Cập nhật danh sách chặn & thu hồi ngầm trong ca khi có mạng
  useEffect(() => {
    if (!session || !shift) return;
    const t = setInterval(() => {
      if (!offlineRef.current && shiftRef.current) void loadRef(shiftRef.current.assignment, true);
    }, REF_REFRESH_EVERY_MS);
    return () => clearInterval(t);
  }, [session, shift, loadRef]);

  useEffect(() => {
    if (shift) void loadRef(shift.assignment);
  }, [shift?.id, loadRef]);

  // Có mạng lại thì tải lại phần chưa tải được.
  useEffect(() => {
    if (!offline && shiftRef.current && !refRef.current) void loadRef(shiftRef.current.assignment);
  }, [offline, loadRef]);

  const openShift = useCallback(
    async (assignment: ShiftAssignment) => {
      const opened = await guard(api.openPosShift({ assignment_id: assignment.id, device_time: Date.now() }));
      await db().syncClockOffset(opened.clock_offset_ms);
      setSummary(null);
      await delLong(kv, KEY_SUMMARY);
      await setShift(opened, true);
      await refreshLog();
    },
    [api, db, guard, refreshLog, setShift],
  );

  const startTrip = useCallback(
    async (direction: Direction) => {
      await appendEvent({ kind: "TRIP_START", trip_id: newId(), direction });
      await refreshLog();
      setLastCard(null);
      void flush();
    },
    [appendEvent, refreshLog, flush, newId],
  );

  // ---------- SOS (docs/04-functions/sos-incident.md) ----------
  const [sos, setSos] = useState<SosState | null>(null);
  const sosControl = useMemo(
    () =>
      createSos({
        api,
        load: () => readJson<SosState>(kv, KEY_SOS),
        save: (state) => (state ? writeJson(kv, KEY_SOS, state) : delLong(kv, KEY_SOS)),
        onChange: setSos,
        // Mất mạng, quá giờ, máy chủ lỗi hay hết phiên thì còn thử lại; còn lại là bị từ chối hẳn
        refusal: (err) =>
          err instanceof ApiError && err.problem.status >= 400 && err.problem.status < 500 && ![401, 408, 429].includes(err.problem.status)
            ? err.problem.detail || err.problem.title || "Máy chủ từ chối."
            : null,
      }),
    [api],
  );
  useEffect(() => {
    void sosControl.restore();
  }, [sosControl, newId]);
  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => void sosControl.tick(), SOS_EVERY_MS);
    return () => clearInterval(id);
  }, [session, sosControl]);

  const raiseSos = useCallback(async () => {
    const current = shiftRef.current;
    if (!current) return;
    const pressedAt = new Date().toISOString();
    // Không chờ định vị: chỉ lấy vị trí đã biết, quá 1 giây thì gửi không kèm
    const last = await Promise.race([
      Location.getLastKnownPositionAsync().catch(() => null),
      new Promise<null>((done) => setTimeout(() => done(null), 1000)),
    ]);
    await sosControl.raise({
      id: newId(),
      shift_id: current.id,
      trip_id: logRef.current?.trip?.id ?? null,
      lat: last?.coords.latitude ?? null,
      lng: last?.coords.longitude ?? null,
      pressed_at: pressedAt,
    });
  }, [sosControl, newId]);

  const endTrip = useCallback(
    async (incident: boolean) => {
      const trip = logRef.current?.trip;
      if (!trip) return;
      await appendEvent({ kind: "TRIP_END", trip_id: trip.id, incident, auto_closed: false });
      await refreshLog();
      setLastCard(null);
      setReverseWarn(false);
      void flush();
    },
    [appendEvent, refreshLog, flush],
  );

  const moveStopBy = useCallback(
    (delta: number) => {
      const trip = logRef.current?.trip;
      if (!trip) return;
      const length = refRef.current?.stops[trip.direction].length ?? 0;
      setStop(moveStop(length, trip.stopIndex, delta), true);
    },
    [setStop],
  );

  /** Ghi một lượt. `eventId` truyền vào khi ghi lại phần còn thiếu của một đợt bán. */
  const submit = useCallback(
    async (subject: ScanSubject, opts: { eventId?: string } = {}): Promise<Outcome> => {
      if (await autoCloseIfExpired()) {
        throw new Error("Chuyến trước đã tự đóng sau 3 giờ. Hãy bắt đầu chuyến mới.");
      }
      const trip = logRef.current?.trip;
      if (!shiftRef.current || !trip) throw new Error("Chưa bắt đầu chuyến.");
      const outcome = await submitScan(
        {
          store: db(),
          chain,
          shift: shiftRef.current,
          trip,
          ref: refRef.current,
          offline: offlineRef.current,
          skipChildCheck: mode === "mock",
          gps: gpsRef.current,
          newId,
          flush,
          onNetFailure: recordNetFailure,
          showAfterMs: CIRCUIT_DEFAULTS.showLocalAfterMs,
          bgTimeoutMs: CIRCUIT_DEFAULTS.bgTimeoutMs,
        },
        subject,
        opts,
      );
      await refreshLog();
      return outcome;
    },
    [autoCloseIfExpired, chain, db, flush, mode, newId, recordNetFailure, refreshLog],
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
        const outcome = await submit({
          method: "CCCD",
          cccd_hash: cccdHash(key, code.number),
          birth_year: code.birthYear,
          birth_month: code.birthMonth,
          birth_day: code.birthDay,
        });
        const nowAdjusted = Date.now() + (shiftRef.current?.clock_offset_ms ?? 0);
        show({ outcome, age: ageFromBirthYear(code.birthYear, nowAdjusted, code.birthMonth, code.birthDay) });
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
    await dropShift();
    refRef.current = null;
    setRefState({ status: "idle", data: null, error: null });
    setLastCard(null);
  }, [api, chain, flush, guard, dropShift]);

  return {
    api,
    mode,
    hydrated,
    bootError,
    retryBoot: boot,
    drainState,
    reverseWarn,
    setReverseWarn,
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
    exitBanner,
    pickups,
    lastCard,
    endAsk,
    setEndAsk,
    devFlags,
    setDevFlags,
    buildDeviceProof,
    deviceKey,
    readerBlocker,
    applyActiveLogin,
    signOut,
    refreshCurrentShift,
    openShift,
    startTrip,
    endTrip,
    moveStopBy,
    sos,
    raiseSos,
    chooseSos: sosControl.choose,
    clearSos: sosControl.clear,
    submit,
    show,
    scanText,
    tapCard,
    newReceipt,
    saveSale,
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
