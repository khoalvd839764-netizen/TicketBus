import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Location from "expo-location";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
import {
  ApiError,
  createApiClient,
  uuid7,
  type ExitReaderScheduleItem,
} from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";
import {
  ExitReaderSetup,
  type VehicleOption,
} from "../features/exit-reader/ExitReaderSetup";
import {
  evaluateOfflineExitTap,
  exitReaderFormatVnd,
  signExitEvent,
} from "../lib/exitReader";
import {
  applyExitSyncResults,
  cacheExitSchedule,
  countPendingExitEvents,
  enqueueExitEvent,
  getExitMeta,
  initExitReaderSchema,
  listPendingExitEvents,
  listRejectedExitEvents,
  loadCachedExitSchedule,
  loadExitChainState,
  saveExitChainState,
  setExitMeta,
  type QueuedExitRow,
} from "../lib/exitReaderStore";
import { usePosApi } from "../lib/api";
import type { SqliteConnection } from "../lib/db";

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://10.0.2.2:8080").replace(/\/+$/, "");
const API_MODE: "real" | "mock" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";

const SECURE_EXIT_TOKEN = "tb_exit_reader_token_v1";
const SECURE_EXIT_HMAC = "tb_exit_reader_hmac_v1";
const SECURE_EXIT_PLATE = "tb_exit_reader_plate_v1";
const SECURE_DEVICE_KIND = "tb_pos_device_kind_v1";

type DisplayMode =
  | { kind: "IDLE" }
  | { kind: "TOO_SMALL" } // P6
  | { kind: "GREEN_ONLINE"; refundAmount: number; stopSeq: number; stopsTraveled: number | null } // Q1
  | { kind: "GREEN_OFFLINE"; stopSeq: number } // Q2
  | { kind: "YELLOW"; stopSeq: number } // Q3
  | { kind: "GRAY_NO_BOARDING" } // Q4
  | { kind: "GRAY_UNREADABLE" }; // Q5

function makeRandomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  const c = globalThis.crypto;
  if (c && typeof c.getRandomValues === "function") {
    c.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < n; i += 1) out[i] = Math.floor(Math.random() * 256);
  return out;
}

/** Đầu đọc cửa ra (P1–P6, Q1–Q5). Không bao giờ hiện Đỏ chặn khách xuống. */
export default function ExitReaderScreen() {
  const insets = useSafeAreaInsets();
  const { buildDeviceProof } = usePosApi();

  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [hmacKey, setHmacKey] = useState<string | null>(null);
  const [vehiclePlate, setVehiclePlate] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [schedule, setSchedule] = useState<ExitReaderScheduleItem[]>([]);
  const [scheduleUpdatedAt, setScheduleUpdatedAt] = useState<string | null>(null);
  const [pendingCount, setPendingCount] = useState(0);
  const [rejectedRows, setRejectedRows] = useState<QueuedExitRow[]>([]);
  const [showRejected, setShowRejected] = useState(false);
  const [stopSeq, setStopSeq] = useState(1);
  const [display, setDisplay] = useState<DisplayMode>({ kind: "IDLE" });
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const dbRef = useRef<SqliteConnection | null>(null);
  const recentExitsRef = useRef<Map<string, number>>(new Map());
  const syncingRef = useRef(false);
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  const exitApi = useMemo(
    () =>
      createApiClient({
        baseUrl: BASE_URL,
        mode: API_MODE,
        timeoutMs: 8000,
        syncTimeoutMs: 2500,
      }),
    [],
  );

  const flashResult = useCallback((mode: DisplayMode, ms = 3200) => {
    setDisplay(mode);
    if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    if (mode.kind !== "IDLE") {
      clearTimerRef.current = setTimeout(() => {
        setDisplay({ kind: "IDLE" });
      }, ms);
    }
  }, []);

  const refreshQueueStats = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const [cnt, rej] = await Promise.all([
      countPendingExitEvents(db),
      listRejectedExitEvents(db),
    ]);
    setPendingCount(cnt);
    setRejectedRows(rej);
  }, []);

  const authenticateReader = useCallback(async () => {
    const proof = await buildDeviceProof();
    const challenge = await exitApi.createExitReaderDeviceChallenge(proof.public_key);
    const authRes = await exitApi.exitReaderAuth({
      public_key: proof.public_key,
      challenge_id: challenge.challenge_id,
      signature: proof.signature,
    });
    await SecureStore.setItemAsync(SECURE_EXIT_TOKEN, authRes.access_token);
    await SecureStore.setItemAsync(SECURE_EXIT_HMAC, authRes.hmac_key);
    await SecureStore.setItemAsync(SECURE_EXIT_PLATE, authRes.device.vehicle_plate);
    await SecureStore.setItemAsync(SECURE_DEVICE_KIND, "EXIT_READER");
    setToken(authRes.access_token);
    setHmacKey(authRes.hmac_key);
    setVehiclePlate(authRes.device.vehicle_plate);

    const db = dbRef.current;
    if (db) {
      await setExitMeta(db, "vehicle_plate", authRes.device.vehicle_plate);
      const localChain = await loadExitChainState(db);
      if (authRes.event_chain.last_seq > localChain.lastSeq) {
        await saveExitChainState(db, {
          lastSeq: authRes.event_chain.last_seq,
          lastHmacHex: authRes.event_chain.last_hmac_hex,
        });
      }
    }
    return authRes.access_token;
  }, [buildDeviceProof, exitApi]);

  const handleBindVehicle = useCallback(
    async (params: {
      username: string;
      password: string;
      vehiclePlate?: string;
      deviceName: string;
    }): Promise<VehicleOption[] | void> => {
      const proof = await buildDeviceProof();
      const res = await exitApi.posLogin({
        username: params.username,
        password: params.password,
        device: proof,
        device_name: params.deviceName,
        device_kind: "EXIT_READER",
        vehicle_plate: params.vehiclePlate,
      });
      if ("vehicles" in res && Array.isArray((res as { vehicles?: VehicleOption[] }).vehicles)) {
        return (res as { vehicles: VehicleOption[] }).vehicles;
      }
      await authenticateReader();
    },
    [authenticateReader, buildDeviceProof, exitApi],
  );

  // Mở SQLite & khôi phục token, lịch xe, hàng đợi
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const rawDb = await SQLite.openDatabaseAsync("ticketbus_exit_reader.db");
        const conn: SqliteConnection = {
          execAsync: (sql) => rawDb.execAsync(sql),
          runAsync: async (sql, params) => {
            const r = await rawDb.runAsync(sql, params as never[]);
            return { changes: r.changes };
          },
          getFirstAsync: (sql, params) => rawDb.getFirstAsync(sql, params as never[]),
          getAllAsync: (sql, params) => rawDb.getAllAsync(sql, params as never[]),
        };
        await initExitReaderSchema(conn);
        dbRef.current = conn;

        const [savedToken, savedHmac, savedPlate, cached] = await Promise.all([
          SecureStore.getItemAsync(SECURE_EXIT_TOKEN),
          SecureStore.getItemAsync(SECURE_EXIT_HMAC),
          SecureStore.getItemAsync(SECURE_EXIT_PLATE),
          loadCachedExitSchedule(conn),
        ]);
        const metaPlate = savedPlate || (await getExitMeta(conn, "vehicle_plate"));
        if (!active) return;
        setToken(savedToken);
        setHmacKey(savedHmac);
        setVehiclePlate(metaPlate);
        setSchedule(cached.items);
        setScheduleUpdatedAt(cached.updatedAt);
        await refreshQueueStats();
      } catch (err) {
        if (active) setErrorBanner(err instanceof Error ? err.message : "Không mở được bộ nhớ đầu đọc.");
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    };
  }, [refreshQueueStats]);

  const syncQueue = useCallback(
    async (tok: string) => {
      const db = dbRef.current;
      if (!db || syncingRef.current) return;
      syncingRef.current = true;
      try {
        const pending = await listPendingExitEvents(db, 50);
        if (pending.length === 0) return;
        const payload = pending.map((r) => ({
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
        }));
        const res = await exitApi.exitReaderSync(payload, { accessToken: tok });
        await applyExitSyncResults(db, res.results);
        await refreshQueueStats();
      } catch {
        // Giữ nguyên hàng đợi để lần sau gửi lại
      } finally {
        syncingRef.current = false;
      }
    },
    [exitApi, refreshQueueStats],
  );

  const checkHealthAndSync = useCallback(async () => {
    try {
      const net = await Network.getNetworkStateAsync();
      const connected = Boolean(net.isConnected && net.isInternetReachable !== false);
      if (!connected) {
        setOnline(false);
        return;
      }
      if (API_MODE === "real") await exitApi.health();
      setOnline(true);
      if (token) {
        try {
          const sch = await exitApi.getExitReaderSchedule(token);
          setSchedule(sch.items);
          setScheduleUpdatedAt(new Date().toISOString());
          if (dbRef.current) await cacheExitSchedule(dbRef.current, sch.items);
        } catch {
          // giữ lịch đã lưu
        }
        await syncQueue(token);
      }
    } catch {
      setOnline(false);
    }
  }, [exitApi, syncQueue, token]);

  useEffect(() => {
    if (!ready) return;
    void checkHealthAndSync();
    const id = setInterval(() => void checkHealthAndSync(), 12000);
    return () => clearInterval(id);
  }, [checkHealthAndSync, ready]);

  // Gửi vị trí xe định kỳ (bỏ qua nếu mất mạng, không xếp hàng)
  useEffect(() => {
    if (!ready || !token) return;
    let cancelled = false;
    const sendPos = async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (cancelled) return;
        lastCoordsRef.current = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (!online) return;
        await exitApi.sendExitReaderPosition(
          {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy_m: pos.coords.accuracy ?? undefined,
            recorded_at: new Date(pos.timestamp).toISOString(),
          },
          token,
        );
      } catch {
        // bỏ qua lỗi GPS/mạng
      }
    };
    const id = setInterval(() => void sendPos(), 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [exitApi, online, ready, token]);

  const handleTap = useCallback(
    async (input: { method: "NFC" | "QR"; card_uid?: string | null; qr_token?: string | null }) => {
      const db = dbRef.current;
      if (!db || !token || !hmacKey) return;
      const eventId = uuid7(makeRandomBytes);
      const scannedAt = new Date().toISOString();
      const coords = lastCoordsRef.current;
      const baseEvt = {
        event_id: eventId,
        method: input.method,
        card_uid: input.card_uid ?? null,
        qr_token: input.qr_token ?? null,
        stop_seq: stopSeq,
        scanned_at: scannedAt,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
      };

      const enqueueSigned = async () => {
        const chain = await loadExitChainState(db);
        const signed = signExitEvent(hmacKey, chain.lastSeq, chain.lastHmacHex, baseEvt);
        await enqueueExitEvent(db, signed);
        await refreshQueueStats();
      };

      if (!online) {
        const evalRes = evaluateOfflineExitTap(baseEvt, recentExitsRef.current, Date.now());
        if (evalRes.queued) {
          await enqueueSigned();
          flashResult({ kind: "GREEN_OFFLINE", stopSeq });
        } else {
          flashResult({ kind: "YELLOW", stopSeq });
        }
        return;
      }

      try {
        const res = await exitApi.exitReaderTap(baseEvt, { accessToken: token, timeoutMs: 2500 });
        if (res.result === "YELLOW") {
          flashResult({ kind: "YELLOW", stopSeq: res.stop_seq ?? stopSeq });
        } else if (res.result === "GRAY") {
          flashResult({ kind: "GRAY_NO_BOARDING" });
        } else {
          flashResult({
            kind: "GREEN_ONLINE",
            refundAmount: res.refund_amount ?? 0,
            stopSeq: res.stop_seq ?? stopSeq,
            stopsTraveled: res.stops_traveled ?? null,
          });
        }
      } catch (err) {
        if (err instanceof ApiError && err.problem.status === 401) {
          setErrorBanner("Chứng chỉ đầu đọc hết hạn hoặc bị thu hồi. Liên hệ IT đơn vị.");
        }
        // Mất mạng / quá hạn chờ -> ghi SQLite với CÙNG event_id để /sync không hoàn hai lần
        setOnline(false);
        const evalRes = evaluateOfflineExitTap(baseEvt, recentExitsRef.current, Date.now());
        if (evalRes.queued) {
          await enqueueSigned();
          flashResult({ kind: "GREEN_OFFLINE", stopSeq });
        } else {
          flashResult({ kind: "YELLOW", stopSeq });
        }
      }
    },
    [exitApi, flashResult, hmacKey, online, refreshQueueStats, stopSeq, token],
  );

  // P1: chưa gắn xe
  if (ready && (!token || !hmacKey)) {
    return <ExitReaderSetup onBind={handleBindVehicle} />;
  }

  // Q1–Q5: màn phản hồi kết quả (KHÔNG BAO GIỜ MÀU ĐỎ)
  if (display.kind === "GREEN_ONLINE" || display.kind === "GREEN_OFFLINE") {
    return (
      <View style={[styles.resultScreen, { backgroundColor: colors.hopLe, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.resultIconBox}>
          <Icon name="check" size={72} color={colors.trangNga} />
        </View>
        <Txt weight="bold" size={22} color={colors.trangNga}>
          Đã ghi nhận xuống
        </Txt>
        <Txt weight="number" size={44} color={colors.trangNga} align="center">
          {display.kind === "GREEN_ONLINE"
            ? display.refundAmount > 0
              ? `Hoàn ${exitReaderFormatVnd(display.refundAmount)}`
              : "Đã xác nhận"
            : "Hoàn sau"}
        </Txt>
        <Txt size={16} color={colors.trangNga} align="center">
          {display.kind === "GREEN_ONLINE"
            ? `Trạm ${display.stopSeq}${display.stopsTraveled ? `, đi ${display.stopsTraveled} trạm` : ""}`
            : "Tiền hoàn tính khi có mạng lại"}
        </Txt>
      </View>
    );
  }

  if (display.kind === "YELLOW") {
    return (
      <View style={[styles.resultScreen, { backgroundColor: colors.daQuet, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={[styles.resultIconBox, { borderColor: colors.muc }]}>
          <Icon name="warn" size={68} color={colors.muc} />
        </View>
        <Txt weight="bold" size={22} color={colors.muc}>
          Đã quẹt xuống
        </Txt>
        <Txt weight="number" size={44} color={colors.muc}>
          Trạm {display.stopSeq}
        </Txt>
        <Txt size={16} color={colors.muc}>
          Không cần quẹt lại
        </Txt>
      </View>
    );
  }

  if (display.kind === "GRAY_NO_BOARDING" || display.kind === "GRAY_UNREADABLE") {
    return (
      <View style={[styles.resultScreen, { backgroundColor: colors.matMang, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.resultIconBox}>
          <Icon name={display.kind === "GRAY_NO_BOARDING" ? "ques" : "redo"} size={64} color={colors.trangNga} />
        </View>
        <Txt weight="bold" size={20} color={colors.trangNga} align="center">
          {display.kind === "GRAY_NO_BOARDING" ? "Không tìm thấy lượt lên" : "Chưa đọc được mã"}
        </Txt>
        <Txt weight="bold" size={40} color={colors.trangNga} align="center">
          {display.kind === "GRAY_NO_BOARDING" ? "Không hoàn" : "Quẹt lại"}
        </Txt>
        <Txt size={15} color={colors.trangNga} align="center" style={{ paddingHorizontal: 24 }}>
          {display.kind === "GRAY_NO_BOARDING"
            ? "Mời xuống xe bình thường"
            : 'Mở lại mã QR, hoặc bấm "Tôi đã xuống xe" trên app'}
        </Txt>
      </View>
    );
  }

  const currentRoute = schedule[0] ?? null;

  // P4: Tuyến đồng giá / không bật đầu đọc
  if (currentRoute && (!currentRoute.reader_enabled || currentRoute.fare_mode === "FLAT")) {
    return (
      <View style={[styles.rootDark, { paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) }]}>
        <View style={styles.topRow}>
          <Txt weight="bold" size={18} color={colors.trangNga}>
            {currentRoute.route_ref}, {currentRoute.direction === "OUT" ? "chiều đi" : "chiều về"}
          </Txt>
          <View style={[styles.pill, !online && styles.pillOffline]}>
            <Txt weight="bold" size={13} color={online ? colors.trangNga : colors.muc}>
              {online ? "Online" : "Offline"}
            </Txt>
          </View>
        </View>
        <View style={styles.centerBlock}>
          <Txt weight="bold" size={32} color={colors.trangNga} align="center">
            Không cần quẹt xuống
          </Txt>
          <Txt size={16} color={colors.trangNga} align="center" style={{ opacity: 0.85 }}>
            Tuyến {currentRoute.route_ref} một giá cho mọi quãng đường
          </Txt>
        </View>
      </View>
    );
  }

  // P2 (Online), P3 (Offline), P5 (Chưa có lịch), P6 (Đưa gần hơn)
  return (
    <View style={[styles.root, { paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 20) }]}>
      <View style={styles.topRow}>
        <Txt weight="bold" size={18} color={colors.trangNga}>
          {currentRoute
            ? `${currentRoute.route_ref}, ${currentRoute.direction === "OUT" ? "chiều đi" : "chiều về"}`
            : vehiclePlate || "Đầu đọc cửa ra"}
        </Txt>
        <Pressable onPress={() => setShowRejected((v) => !v)} style={[styles.pill, !online && styles.pillOffline]}>
          <Txt weight="bold" size={13} color={online ? colors.trangNga : colors.muc}>
            {online ? "Online" : "Offline"}
          </Txt>
        </Pressable>
      </View>

      {errorBanner ? <Alert tone="chan" title="Cảnh báo" message={errorBanner} /> : null}

      <View style={styles.centerBlock}>
        {currentRoute ? (
          <>
            <Txt size={15} color={colors.trangNga} style={{ opacity: 0.85 }}>
              Đang ở
            </Txt>
            <Txt weight="number" size={48} color={colors.vangDong}>
              Trạm {stopSeq}
            </Txt>
          </>
        ) : null}

        <GlassPanel style={styles.readerFrame}>
          {display.kind === "TOO_SMALL" ? (
            <View style={styles.smallQrBox}>
              <Icon name="qr" size={64} color={colors.vangDong} />
            </View>
          ) : (
            <View style={styles.promptPill}>
              <Icon name="qr" size={26} color={colors.vangDong} />
              <Txt weight="bold" size={22} color={colors.trangNga}>
                QR hoặc thẻ
              </Txt>
              <Icon name="nfc" size={26} color={colors.vangDong} />
            </View>
          )}
        </GlassPanel>

        <Txt weight="bold" size={32} color={colors.trangNga} align="center">
          {display.kind === "TOO_SMALL" ? "Đưa gần hơn" : "Quẹt khi xuống xe"}
        </Txt>
        <Txt size={16} color={colors.trangNga} align="center" style={{ opacity: 0.85 }}>
          {display.kind === "TOO_SMALL"
            ? "Mã còn nhỏ trong khung"
            : !currentRoute
              ? "Chưa có lịch hôm nay, tuyến sẽ được xác định sau"
              : online
                ? "Đi ngắn được hoàn tiền"
                : "Tiền hoàn sẽ tính sau"}
        </Txt>
      </View>

      <View style={styles.bottomBlock}>
        {pendingCount > 0 ? (
          <Txt weight="semibold" size={16} color={colors.trangNga} align="center">
            Chờ gửi: {pendingCount} lượt
          </Txt>
        ) : scheduleUpdatedAt ? (
          <Txt size={12} color={colors.trangNga} align="center" style={{ opacity: 0.7 }}>
            Lịch cập nhật: {new Date(scheduleUpdatedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}
          </Txt>
        ) : null}

        {showRejected && rejectedRows.length > 0 ? (
          <View style={styles.rejectedBox}>
            <Txt weight="bold" size={13} color={colors.vangDong}>
              Sự kiện bị từ chối ({rejectedRows.length}) — chờ IT kiểm tra:
            </Txt>
            {rejectedRows.slice(0, 3).map((r) => (
              <Txt key={r.event_id} size={12} color={colors.trangNga}>
                #{r.device_seq} · {r.reject_code}
              </Txt>
            ))}
          </View>
        ) : null}

        {__DEV__ ? (
          <View style={styles.devBar}>
            <Button
              compact
              variant="onDark"
              label="Thử NFC (API)"
              onPress={() => void handleTap({ method: "NFC", card_uid: "DEV-READER-01" })}
            />
            <Button
              compact
              variant="onDark"
              label="Thử QR nhỏ"
              onPress={() => flashResult({ kind: "TOO_SMALL" }, 2200)}
            />
            <Button
              compact
              variant="onDark"
              label={`Trạm +1 (${stopSeq})`}
              onPress={() => setStopSeq((s) => s + 1)}
            />
            <Button
              compact
              variant="onDark"
              label="Đồng bộ"
              onPress={() => void checkHealthAndSync()}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt, paddingHorizontal: 20, justifyContent: "space-between" },
  rootDark: { flex: 1, backgroundColor: colors.xanhDongCo, paddingHorizontal: 20, justifyContent: "space-between" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  pill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.hopLe,
  },
  pillOffline: { backgroundColor: colors.trangNga },
  centerBlock: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  readerFrame: {
    width: "100%",
    height: 260,
    alignItems: "center",
    justifyContent: "center",
  },
  promptPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 999,
    backgroundColor: colors.xanhDongCo,
  },
  smallQrBox: {
    width: 120,
    height: 120,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: colors.trangNga,
    alignItems: "center",
    justifyContent: "center",
  },
  bottomBlock: { gap: 10 },
  rejectedBox: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.xanhDongCo,
    gap: 4,
  },
  devBar: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center" },
  resultScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 14,
    paddingHorizontal: 24,
  },
  resultIconBox: {
    width: 150,
    height: 150,
    borderRadius: 36,
    borderWidth: 4,
    borderColor: colors.trangNga,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
});
