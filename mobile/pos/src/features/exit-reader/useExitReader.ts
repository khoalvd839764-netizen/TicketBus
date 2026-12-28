/** Trạng thái và hiệu ứng của đầu đọc cửa ra; luật nằm trong lib/exitReader*. */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import { Camera } from "react-native-vision-camera";
import { ApiError, type ExitReaderScheduleResponse, type ReaderVehicleOption } from "@ticketbus/api-client";
import type { AimCode } from "../../lib/aim";
import { askIfNeeded, askPermission } from "../../lib/askPermission";
import { unreadSmallCode } from "../../lib/aim";
import { formatPosError, usePosApi } from "../../lib/api";
import { CIRCUIT_DEFAULTS, CircuitBreaker } from "../../lib/circuitBreaker";
import { createScanGate } from "../../lib/codes";
import { checkHealth, isOsOffline, probeHealth } from "../../lib/connectivity";
import type { SqliteConnection } from "../../lib/db";
import {
  authenticateReader,
  cardSubject,
  createReauth,
  exitErrorKind,
  handleExitTap,
  readExitQr,
  syncExitQueue,
  type ExitView,
} from "../../lib/exitReaderFlow";
import { currentService, isResting, locateStop, stopsOf, usableFix, type CurrentService } from "../../lib/exitReaderPlace";
import { ExitReaderStore, type QueuedExitRow } from "../../lib/exitReaderStore";
import { createNfcReader } from "../../lib/nfc";
import { playResult } from "../../lib/sound";
import type { Size } from "../../lib/track";
import { createRandom, uuid7 } from "../../lib/uuid7";
import { freshPosition, startVehicleGpsSender, wantsVehiclePosition, type GpsFix } from "../../lib/vehicleGps";
import { DEVICE_KIND_KEY, HMAC_KEY, PLATE_KEY, TOKEN_KEY } from "./keys";

const RESULT_MS = 1200;
const TICK_MS = CIRCUIT_DEFAULTS.healthIntervalMs;
const SCHEDULE_EVERY_MS = 30_000;
/** scan-ticket: không nhắc trước 0,8 giây. */
const SMALL_HINT_AFTER_MS = 800;
const SMALL_HINT_GONE_MS = 600;

export type ReaderPhase = "loading" | "setup" | "connecting" | "ready" | "suspended" | "revoked";

export interface BindParams {
  username: string;
  password: string;
  vehiclePlate?: string;
  deviceName: string;
}

async function openStore(): Promise<ExitReaderStore> {
  const db = await SQLite.openDatabaseAsync("ticketbus_exit_reader_v2.db");
  const store = new ExitReaderStore(db as unknown as SqliteConnection);
  await store.init();
  return store;
}

export function useExitReader() {
  const { api, hydrated, deviceKey, readerBlocker } = usePosApi();
  const [phase, setPhase] = useState<ReaderPhase>("loading");
  const [plate, setPlate] = useState<string | null>(null);
  const [offline, setOfflineState] = useState(true);
  const [schedule, setSchedule] = useState<ExitReaderScheduleResponse | null>(null);
  const [stopName, setStopName] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [rejected, setRejected] = useState<QueuedExitRow[]>([]);
  const [view, setView] = useState<ExitView | null>(null);
  const [tooSmall, setTooSmall] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locationDenied, setLocationDenied] = useState(false);
  /** Android bỏ qua hộp thoại quyền thứ hai mở cùng lúc: xin camera, rồi vị trí, xong mới bật khung ngắm. */
  const [permissionsAsked, setPermissionsAsked] = useState(false);
  const [, setClockTick] = useState(0);

  const storeRef = useRef<ExitReaderStore | null>(null);
  const tokenRef = useRef<string | null>(null);
  const breakerRef = useRef(new CircuitBreaker(CIRCUIT_DEFAULTS));
  const offlineRef = useRef(true);
  const phaseRef = useRef<ReaderPhase>("loading");
  const scheduleRef = useRef<ExitReaderScheduleResponse | null>(null);
  const fetchedAtRef = useRef(0);
  /** Giờ server trừ giờ máy; đầu đọc không có ca nên đo lại mỗi lần tải lịch. */
  const offsetRef = useRef(0);
  const fixRef = useRef<GpsFix | null>(null);
  const stopRef = useRef({ key: "", index: 0 });
  const busyRef = useRef(false);
  const syncingRef = useRef(false);
  const gate = useRef(createScanGate()).current;
  const newId = useRef((() => {
    const random = createRandom(`${Date.now()}|${Math.random()}|${Math.random()}`);
    return () => uuid7(random);
  })()).current;
  const clearTimer = useRef<ReturnType<typeof setTimeout>>();
  const small = useRef({ since: 0, last: 0 });
  const smallTimer = useRef<ReturnType<typeof setTimeout>>();

  const serverNow = () => Date.now() + offsetRef.current;

  const goPhase = useCallback((p: ReaderPhase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);
  const setOffline = useCallback((v: boolean) => {
    offlineRef.current = v;
    setOfflineState(v);
  }, []);

  const service = (): CurrentService | null => currentService(scheduleRef.current, fetchedAtRef.current, serverNow());

  /** Trạm theo lần đo mới nhất; đổi ca, chiều hoặc chuyến thì tìm lại từ đầu. */
  const locate = () => {
    const svc = service();
    const key = `${svc?.item.route_id}|${svc?.direction}|${svc?.item.running_trip_id}`;
    if (key !== stopRef.current.key) stopRef.current = { key, index: 0 };
    const fix = usableFix(fixRef.current, Date.now());
    const found = locateStop(stopsOf(svc), fix, stopRef.current.index);
    if (found) stopRef.current.index = found.index;
    return { fix, stop: found?.stop ?? null };
  };
  const locateRef = useRef(locate);
  locateRef.current = locate;

  const refreshStats = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    setPendingCount(await store.pendingCount());
    setRejected(await store.rejected());
  }, []);

  const markRevoked = useCallback(async () => {
    tokenRef.current = null;
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await storeRef.current?.setMeta("revoked", "1");
    await storeRef.current?.setMeta("suspended", "");
    goPhase("revoked");
    await refreshStats();
  }, [goPhase, refreshStats]);

  const markSuspended = useCallback(async () => {
    tokenRef.current = null;
    await SecureStore.deleteItemAsync(TOKEN_KEY);
    await storeRef.current?.setMeta("suspended", "1");
    await storeRef.current?.setMeta("revoked", "");
    goPhase("suspended");
    await refreshStats();
  }, [goPhase, refreshStats]);

  const signInRef = useRef<() => Promise<void>>(async () => {});
  signInRef.current = async () => {
    const res = await authenticateReader({ api, ...deviceKey });
    await SecureStore.setItemAsync(TOKEN_KEY, res.access_token);
    await SecureStore.setItemAsync(HMAC_KEY, res.hmac_key);
    await SecureStore.setItemAsync(PLATE_KEY, res.device.vehicle_plate ?? "");
    await storeRef.current!.applyAuth(res.hmac_key, res.event_chain);
    await storeRef.current!.setMeta("revoked", "");
    await storeRef.current!.setMeta("suspended", "");
    tokenRef.current = res.access_token;
    setPlate(res.device.vehicle_plate);
    setError(null);
    goPhase("ready");
  };
  const reauth = useRef(createReauth(() => signInRef.current())).current;

  const signIn = useCallback(
    async (force = false) => {
      try {
        return await reauth(force);
      } catch (err) {
        const kind = exitErrorKind(err);
        if (kind === "suspended") await markSuspended();
        else if (kind === "revoked") await markRevoked();
        else setError(formatPosError(err));
        return false;
      }
    },
    [markRevoked, markSuspended, reauth],
  );

  const onApiError = useCallback(
    async (err: unknown) => {
      const kind = exitErrorKind(err);
      if (kind === "suspended") await markSuspended();
      else if (kind === "revoked") await markRevoked();
      else if (kind === "auth") {
        tokenRef.current = null;
        await signIn();
      } else if (kind === "network") {
        breakerRef.current.onFailure();
        setOffline(breakerRef.current.isOffline);
      }
    },
    [markRevoked, markSuspended, setOffline, signIn],
  );

  const refreshSchedule = useCallback(async () => {
    const token = tokenRef.current;
    const store = storeRef.current;
    if (!token || !store) return;
    const sentAt = Date.now();
    const res = await api.getExitReaderSchedule(token);
    offsetRef.current = Math.round(Date.parse(res.server_time) - (sentAt + Date.now()) / 2) || 0;
    fetchedAtRef.current = serverNow();
    scheduleRef.current = res;
    setSchedule(res);
    await store.saveSchedule(res);
    await store.setMeta("clock_offset_ms", String(offsetRef.current));
    await store.setMeta("schedule_fetched_at", String(fetchedAtRef.current));
  }, [api]);

  const sync = useCallback(async () => {
    const store = storeRef.current;
    const token = tokenRef.current;
    if (!store || !token || syncingRef.current) return;
    syncingRef.current = true;
    try {
      await syncExitQueue(store, (events) => api.exitReaderSync(events, { accessToken: token, timeoutMs: 15_000 }));
    } catch (err) {
      await onApiError(err);
    } finally {
      syncingRef.current = false;
      await refreshStats();
    }
  }, [api, onApiError, refreshStats]);

  const tick = useCallback(async () => {
    const p = phaseRef.current;
    if (p !== "ready" && p !== "connecting") return;
    if (offlineRef.current) {
      await checkHealth(breakerRef.current, () => api.health());
      setOffline(breakerRef.current.isOffline);
    }
    if (!tokenRef.current) await signIn();
    if (!offlineRef.current && tokenRef.current) {
      await sync();
      if (serverNow() - fetchedAtRef.current >= SCHEDULE_EVERY_MS) await refreshSchedule().catch(onApiError);
    }
    setClockTick((n) => n + 1);
  }, [api, onApiError, refreshSchedule, setOffline, signIn, sync]);

  // Mở kho và khôi phục đăng nhập, lịch đã lưu
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const store = await openStore();
        storeRef.current = store;
        if ((await SecureStore.getItemAsync(DEVICE_KIND_KEY)) !== "EXIT_READER") {
          if (active) goPhase("setup");
          return;
        }
        const [token, key, savedPlate] = await Promise.all([TOKEN_KEY, HMAC_KEY, PLATE_KEY].map((k) => SecureStore.getItemAsync(k)));
        offsetRef.current = Number(await store.getMeta("clock_offset_ms")) || 0;
        fetchedAtRef.current = Number(await store.getMeta("schedule_fetched_at")) || 0;
        const cached = await store.loadSchedule();
        const revoked = (await store.getMeta("revoked")) === "1";
        const suspended = (await store.getMeta("suspended")) === "1";
        if (key) await store.applyAuth(key, null);
        if (!active) return;
        tokenRef.current = token;
        scheduleRef.current = cached;
        setSchedule(cached);
        setPlate(savedPlate);
        goPhase(revoked ? "revoked" : suspended ? "suspended" : key ? "ready" : "connecting");
        await refreshStats();
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Không mở được bộ nhớ đầu đọc.");
      }
    })();
    return () => {
      active = false;
      clearTimeout(clearTimer.current);
      clearTimeout(smallTimer.current);
    };
  }, [goPhase, refreshStats]);

  // Cầu dao: khởi đầu coi là chưa có mạng cho tới khi health check đạt
  const running = phase === "ready" || phase === "connecting";
  useEffect(() => {
    if (!running) return;
    const breaker = breakerRef.current;
    const probe = () =>
      probeHealth({ breaker, health: () => api.health() }).then(async () => {
        setOffline(breaker.isOffline);
        await tick();
      });
    let connected = true;
    const onState = (state: Network.NetworkState) => {
      if (isOsOffline(state)) {
        connected = false;
        breaker.onOsOffline();
        setOffline(true);
      } else if (!isOsOffline(state) && !connected) {
        connected = true;
        void probe();
      } else if (!offlineRef.current && state.isInternetReachable === false) {
        void checkHealth(breaker, () => api.health()).then((ok) => {
          if (!ok) {
            connected = false;
            breaker.onOsOffline();
            setOffline(true);
          }
        });
      }
    };
    breaker.onOsOffline();
    setOffline(true);
    void probe();
    void Network.getNetworkStateAsync().then(onState, () => {});
    const sub = Network.addNetworkStateListener(onState);
    const timer = setInterval(() => void tick(), TICK_MS);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [running, api, setOffline, tick]);

  // Xin quyền camera và vị trí, theo dõi GPS
  const ready = phase === "ready";
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let watching: Location.LocationSubscription | null = null;
    const start = async (ask: boolean) => {
      try {
        const perm = ask ? await askPermission(() => askIfNeeded(Location.getForegroundPermissionsAsync, Location.requestForegroundPermissionsAsync)) : await Location.getForegroundPermissionsAsync();
        if (cancelled) return;
        setLocationDenied(!perm.granted);
        if (!perm.granted || watching) return;
        const sub = await Location.watchPositionAsync(
          // Máy gắn trên xe, không ai trả lời hộp thoại cài đặt của Google
          { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 0, mayShowUserSettingsDialog: false },
          (loc) => {
            fixRef.current = {
              lat: loc.coords.latitude,
              lng: loc.coords.longitude,
              accuracy_m: loc.coords.accuracy ?? null,
              at: loc.timestamp,
            };
            setStopName(locateRef.current().stop?.name ?? null);
          },
        );
        if (cancelled || watching) sub.remove();
        else watching = sub;
      } catch {
        // Máy không có GPS: vẫn ghi lượt, không gửi trạm
      }
    };
    void (async () => {
      if (Camera.getCameraPermissionStatus() !== "granted") await askPermission(() => Camera.requestCameraPermission()).catch(() => {});
      await start(true);
      if (!cancelled) setPermissionsAsked(true);
    })();
    const app = AppState.addEventListener("change", (s) => s === "active" && void start(false));
    // Mất GPS thì không tiếp tục hiện trạm cũ
    // Theo dõi GPS chưa chạy được (vị trí vừa bật lại, lỗi tạm) thì thử lại
    const stale = setInterval(() => {
      setStopName(locateRef.current().stop?.name ?? null);
      if (!watching) void start(false);
    }, 5000);
    return () => {
      cancelled = true;
      watching?.remove();
      app.remove();
      clearInterval(stale);
    };
  }, [ready]);

  // Vị trí xe: chỉ khi có mạng, đang trong chuyến và tuyến cần
  useEffect(() => {
    if (!ready) return;
    return startVehicleGpsSender({
      isOnline: () => !offlineRef.current && !!tokenRef.current,
      getTripContext: () => {
        const item = service()?.item;
        if (!item?.running_trip_id || !wantsVehiclePosition(item.fare_mode, item.exit_methods as ("APP" | "READER")[])) return null;
        return { trip_id: item.running_trip_id, vehicle_plate: item.vehicle_plate };
      },
      getPosition: async () => freshPosition(fixRef.current, Date.now(), offsetRef.current),
      send: (p) =>
        api.sendExitReaderPosition(
          { lat: p.lat, lng: p.lng, accuracy_m: p.accuracy_m ?? undefined, recorded_at: p.recorded_at },
          tokenRef.current!,
        ),
    });
  }, [ready, api]);

  const dismissView = useCallback(() => {
    clearTimeout(clearTimer.current);
    setView(null);
  }, []);

  const show = useCallback((next: ExitView) => {
    setView(next);
    if (next.kind === "REFUND" || next.kind === "LATER") playResult("GREEN");
    else if (next.kind === "YELLOW") playResult("YELLOW");
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setView(null), RESULT_MS);
  }, []);

  const current = service();
  const resting = !!current && isResting(current.item, serverNow());

  const tap = async (method: "QR" | "NFC", value: string, subjectKey: string) => {
    const store = storeRef.current;
    if (!store) return;
    busyRef.current = true;
    try {
      const { fix, stop } = locate();
      const { view: next, background } = await handleExitTap(
        {
          store,
          online: !offlineRef.current && !!tokenRef.current,
          showAfterMs: CIRCUIT_DEFAULTS.showLocalAfterMs,
          send: (event) => api.exitReaderTap(event, { accessToken: tokenRef.current!, timeoutMs: CIRCUIT_DEFAULTS.bgTimeoutMs }),
          onSuccess: () => breakerRef.current.onSuccess(),
          onFailure: () => {
            breakerRef.current.onFailure();
            setOffline(breakerRef.current.isOffline);
          },
          onAuthError: (kind) => {
            if (kind === "suspended") void markSuspended();
            else if (kind === "revoked") void markRevoked();
            else {
              tokenRef.current = null;
              void signIn();
            }
          },
        },
        {
          subjectKey,
          stopName: stop?.name ?? null,
          nowMs: serverNow(),
          event: {
            event_id: newId(),
            method,
            card_uid: method === "NFC" ? value : null,
            qr_token: method === "QR" ? value : null,
            stop_seq: stop?.seq ?? null,
            scanned_at: new Date(serverNow()).toISOString(),
            lat: fix?.lat ?? null,
            lng: fix?.lng ?? null,
          },
        },
      );
      show(next);
      await refreshStats();
      // /sync ngay sau /tap: cùng event_id nên server không hoàn hai lần
      void background.then(() => (offlineRef.current ? refreshStats() : sync()));
    } catch (err) {
      setError(`Chưa ghi được lượt. ${formatPosError(err)}`);
    } finally {
      busyRef.current = false;
    }
  };

  const active = () => phaseRef.current === "ready" && !resting;

  const onCode = (raw: string) => {
    if (!active()) return;
    const parsed = readExitQr(raw, scheduleRef.current?.server_keys ?? [], Math.floor(serverNow() / 1000));
    if (!gate(parsed?.subjectKey ?? `bad:${raw}`, Date.now(), busyRef.current)) return;
    setTooSmall(false);
    if (parsed) void tap("QR", raw, parsed.subjectKey);
    else show({ kind: "UNREADABLE" });
  };

  const onCard = (uid: string) => {
    if (active() && gate(`nfc:${uid}`, Date.now(), busyRef.current)) void tap("NFC", uid, cardSubject(uid));
  };
  // Camera và NFC giữ hàm của lần dựng trước, nên gọi qua ref
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const readCode = useCallback((raw: string) => onCodeRef.current(raw), []);
  const onCardRef = useRef(onCard);
  onCardRef.current = onCard;
  const listening = ready && !resting;
  useEffect(() => {
    if (!listening) return;
    const reader = createNfcReader();
    void reader.start((uid) => onCardRef.current(uid));
    return () => void reader.stop();
  }, [listening]);

  /** P6: máy thấy mã nhưng mã còn quá nhỏ để giải. */
  const onFrame = (codes: AimCode[], image: Size, viewSize: Size, portrait: boolean) => {
    if (!unreadSmallCode(codes, image, viewSize, portrait)) return;
    const now = Date.now();
    if (now - small.current.last > SMALL_HINT_GONE_MS) small.current.since = now;
    small.current.last = now;
    if (now - small.current.since < SMALL_HINT_AFTER_MS) return;
    setTooSmall(true);
    clearTimeout(smallTimer.current);
    smallTimer.current = setTimeout(() => setTooSmall(false), SMALL_HINT_GONE_MS);
  };

  /** P1: IT đăng nhập một lần và chọn xe. Trả danh sách xe khi còn phải chọn. */
  const bind = async (params: BindParams): Promise<ReaderVehicleOption[] | void> => {
    const blocker = await readerBlocker();
    if (blocker) throw new Error(blocker);
    const publicKey = await deviceKey.publicKey();
    const challenge = await api.createPosDeviceChallenge(publicKey);
    try {
      const res = await api.posLogin({
        username: params.username,
        password: params.password,
        device: { public_key: publicKey, challenge_id: challenge.challenge_id, signature: await deviceKey.sign(challenge.nonce) },
        device_name: params.deviceName,
        device_kind: "EXIT_READER",
        vehicle_plate: params.vehiclePlate,
      });
      if (res.device_status !== "PREPARED") throw new Error("Tài khoản này không chuẩn bị được đầu đọc. Dùng tài khoản IT đơn vị.");
    } catch (err) {
      if (err instanceof ApiError && err.problem.code === "VEHICLE_REQUIRED") {
        return (err.problem as unknown as { vehicles?: ReaderVehicleOption[] }).vehicles ?? [];
      }
      throw err;
    }
    // Server đã ghi máy là đầu đọc: từ đây máy chỉ còn màn quẹt, kể cả khi bước đăng nhập máy lỗi
    await SecureStore.setItemAsync(DEVICE_KIND_KEY, "EXIT_READER");
    goPhase("connecting");
    await signIn(true);
  };

  return {
    canBind: hydrated,
    phase,
    plate,
    offline,
    schedule,
    current,
    resting,
    stopName,
    pendingCount,
    rejected,
    view,
    dismissView,
    tooSmall,
    error,
    locationDenied,
    permissionsAsked,
    bind,
    retry: () => signIn(true),
    onCode: readCode,
    onCard,
    onFrame,
  };
}
