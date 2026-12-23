import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Linking, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { createRandom, uuid7, type ActiveTrip, type ExitConfirmResult, type RouteDetail } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";
import Svg, { Circle } from "react-native-svg";
import { Backdrop, Header, InfoRow, SheetScreen } from "../features/common/ui";
import { formatMoney } from "../features/home/money";
import {
  Aborted,
  claimExitIds,
  DEFAULT_PARAMS,
  ExitSignError,
  exitMessage,
  exitTitle,
  MEASURE_HINT,
  MeasureError,
  nearestStopAfter,
  quickSignalPosition,
  resendPending,
  runExit,
  sendAndPollExitSignal,
  SIGNATURE_HINT,
  pickParams,
  toServerTime,
  type ExitEnd,
  type ExitParams,
  type ExitPhase,
  type ExitSignalStatus,
  type Fix,
  WAIT_STOP_MAX_SECONDS,
  type PendingExit,
} from "../logic/exit";
import { dayTimeLabel } from "../logic/time";
import { formatApiError, usePassengerApi } from "../lib/api";
import { busyExits, dropPending, loadParams, loadPending, saveParams, savePending, signExit } from "../lib/exitStore";
import { withCache } from "../lib/fileStore";
import { ensureLocationReady, measureFix, signalPosition } from "../lib/location";
import { loadRegistration } from "../lib/storage";

const AWAKE_TAG = "exit-confirm";

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Aborted());
    const stop = () => {
      clearTimeout(timer);
      reject(new Aborted());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop);
  });
}

interface Outcome {
  ok: boolean;
  title: string;
  message: string;
  result?: ExitConfirmResult;
  openSettings?: boolean;
}

function describe(end: ExitEnd): Outcome {
  if (end.kind === "cancelled") {
    return { ok: false, title: "Đã hủy xác nhận", message: "Giữ ứng dụng mở trong lúc đếm. Bấm lại từ đầu khi sẵn sàng." };
  }
  if (end.kind === "saved") {
    return { ok: false, title: "Đã lưu, chờ có mạng", message: "Ứng dụng sẽ tự gửi khi có mạng, trong vòng 24 giờ." };
  }
  if (end.kind === "stop_wait_timeout") {
    return {
      ok: false,
      title: "Chưa tới trạm nào",
      message: `Chưa tới trạm nào trong ${WAIT_STOP_MAX_SECONDS / 60} phút, bấm lại khi sắp xuống.`,
    };
  }
  if (end.kind === "measure_failed") {
    return {
      ok: false,
      title: exitTitle(end.problem),
      message: MEASURE_HINT[end.problem],
      openSettings: end.problem === "PERMISSION_DENIED",
    };
  }
  if (end.kind === "refused") {
    const info = formatApiError(end.error);
    const needsDevice = info.code === "EXIT_SIGNATURE_INVALID" || info.code === "DEVICE_REQUIRED";
    return { ok: false, title: exitTitle(info.code), message: needsDevice ? SIGNATURE_HINT : exitMessage(info.code, info.message) };
  }
  const r = end.result;
  if (r.status === "REFUNDED") {
    return { ok: true, title: `Đã hoàn ${formatMoney(r.refund_amount ?? 0)}`, message: r.message, result: r };
  }
  if (r.status === "PENDING_OFFLINE_ON") {
    return { ok: true, title: "Đã ghi nhận, chờ xe đồng bộ", message: "Tiền sẽ được hoàn khi xe đồng bộ lượt lên.", result: r };
  }
  return { ok: false, title: exitTitle(r.status === "WAITING_BUS" ? "VEHICLE_NEAR" : r.reason_code), message: exitMessage(r.status === "WAITING_BUS" ? "VEHICLE_NEAR" : r.reason_code, r.message), result: r };
}

/**
 * H3–H6, J5–J7 · Chuyến đang đi & xác nhận xuống xe hoàn chênh.
 * Vị trí giả CHỈ tồn tại khi __DEV__ === true (bản release không bao giờ có).
 */
export default function ExitConfirmRoute() {
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const userId = session?.user_id;
  const [trip, setTrip] = useState<ActiveTrip | null>(null);
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [savedParams, setSavedParams] = useState<ExitParams>(DEFAULT_PARAMS);
  const [pending, setPending] = useState<PendingExit | null>(null);
  const [phase, setPhase] = useState<ExitPhase | null>(null);
  const [first, setFirst] = useState<{ fix: Fix; startedAt: number } | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [useDevFakeGps, setUseDevFakeGps] = useState(false);
  /** Lúc bắt đầu chờ xe rời trạm, để đếm ngược H6. */
  const [waitFrom, setWaitFrom] = useState<number | null>(null);
  const [routeRef, setRouteRef] = useState("");
  const [signalStatus, setSignalStatus] = useState<ExitSignalStatus>({ state: "idle" });
  const run = useRef<AbortController | null>(null);
  const signalRun = useRef<AbortController | null>(null);
  /** Chỉ hủy khi xuống nền sau bước hỏi quyền: hộp thoại quyền cũng đưa app xuống nền. */
  const armed = useRef(false);
  const running = phase !== null;

  const load = useCallback(async () => {
    if (!userId) return;
    setLoadError(null);
    setSavedParams((await loadParams(userId)) ?? DEFAULT_PARAMS);
    try {
      const res = await withCache(`active_trip_${userId}`, () => api.getActiveTrip());
      const active = res.data.active_trip;
      setTrip(active);
      setStaleAt(res.stale ? res.at : null);
      setPending((await loadPending(userId)).find((p) => p.scanOnId === (active?.scan_on_id ?? null)) ?? null);
      if (active) {
        void saveParams(userId, pickParams(active));
        const id = active.route.id;
        // Chỉ để hiện tên trạm sắp xuống; không tải được thì bỏ dòng đó
        withCache(`route_${id}`, () => api.getPublicRoute(id)).then(
          (r) => setRoute(r.data),
          () => undefined,
        );
      }
    } catch (e) {
      setTrip(null);
      setLoadError(formatApiError(e).message);
      setPending((await loadPending(userId)).find((p) => p.scanOnId === null) ?? null);
    } finally {
      setLoading(false);
    }
  }, [api, userId]);

  // Rời màn thì hủy lượt đang đếm và dọn timer
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        run.current?.abort();
        signalRun.current?.abort();
      };
    }, [load]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s === "background" && armed.current && run.current?.abort());
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running]);

  const stops = route?.directions.find((d) => d.direction === trip?.direction)?.stops ?? [];
  const boardSeq = trip?.board_stop?.seq ?? 0;

  const params = trip ?? savedParams;

  const confirmExit = async () => {
    if (!userId || run.current) return;
    const scanOnId = trip?.scan_on_id ?? null;
    const controller = new AbortController();
    run.current = controller;
    const fake = __DEV__ && useDevFakeGps && !!trip;
    // Hạt giống riêng cho mỗi lần: tài khoản, giờ máy và hai số ngẫu nhiên
    const makeExitId = () => uuid7(createRandom(`${userId}|${Date.now()}|${Math.random()}|${Math.random()}`));
    const exitIds = claimExitIds(busyExits, makeExitId);
    const exitId = exitIds.next();
    setOutcome(null);
    setFirst(null);
    setWaitFrom(null);
    setRouteRef(trip?.route.ref ?? "");
    setPhase({ kind: "measuring" });
    void activateKeepAwakeAsync(AWAKE_TAG).catch(() => undefined);

    // Báo xuống xe lên POS song song, không bao giờ chặn hoặc làm chậm việc hoàn tiền
    if (scanOnId && trip?.exit_methods.includes("APP")) {
      signalRun.current?.abort();
      const sigCtrl = new AbortController();
      signalRun.current = sigCtrl;
      const sigId = makeExitId();
      void (async () => {
        let pos = fake ? {} : await quickSignalPosition(signalPosition);
        if (fake) {
          const at = stops.find((s) => s.seq > boardSeq) ?? trip.board_stop;
          if (at) pos = { lat: at.lat, lng: at.lng, accuracy_m: 8 };
        }
        if (sigCtrl.signal.aborted) return;
        await sendAndPollExitSignal({
          create: () => api.createExitSignal({ signal_id: sigId, scan_on_id: scanOnId, ...pos }),
          get: (id) => api.getExitSignal(id),
          sleep: (ms) => abortableSleep(ms, sigCtrl.signal),
          now: Date.now,
          aborted: () => sigCtrl.signal.aborted,
          onStatus: (s) => setSignalStatus(s),
        });
      })();
    } else {
      // Không có lượt lên (màn QR, POS offline) thì không báo được tới xe
      setSignalStatus(scanOnId ? { state: "idle" } : { state: "failed" });
    }
    try {
      // Hỏi quyền trước khi bắt đầu đếm: hộp thoại quyền có thể đưa app xuống nền
      if (!fake) await ensureLocationReady();
      armed.current = true;
      const offsetMs = (await loadRegistration(userId))?.clockOffsetMs ?? null;
      const fakeFix = async (): Promise<Fix> => {
        const at = stops.find((s) => s.seq > boardSeq) ?? trip?.board_stop;
        if (!at) throw new MeasureError("GPS_UNAVAILABLE");
        return { lat: at.lat, lng: at.lng, accuracy_m: 8, measured_at: new Date().toISOString(), mocked: false };
      };
      const end = await runExit(
        {
          measure: async () => toServerTime(await (fake ? fakeFix() : measureFix()), offsetMs, Date.now()),
          send: (p) => api.confirmExit(p),
          sign: (p) => signExit(userId, p),
          save: (p) => savePending(userId, p),
          drop: (id) => dropPending(userId, id),
          sleep: (ms) => abortableSleep(ms, controller.signal),
          now: Date.now,
          aborted: () => controller.signal.aborted,
          stops: stops.length ? stops : undefined,
          boardSeq,
          newExitId: exitIds.next,
          onPhase: (p) => {
            if (p.kind === "countdown") setFirst({ fix: p.first, startedAt: p.startedAt });
            if (p.kind === "waiting") setWaitFrom((t) => t ?? Date.now());
            if (p.kind === "waiting_stop") setFirst(null);
            // Lượt đo mới thì đếm lại thời gian chờ xe từ đầu
            if (p.kind === "waiting_stop" || p.kind === "countdown") setWaitFrom(null);
            setNow(Date.now());
            setPhase(p);
          },
        },
        params,
        { exitId, scanOnId },
      );
      finish(end);
    } catch (e) {
      if (e instanceof MeasureError) finish({ kind: "measure_failed", problem: e.problem });
      else if (e instanceof ExitSignError) {
        setOutcome({ ok: false, title: exitTitle("EXIT_SIGNATURE_INVALID"), message: SIGNATURE_HINT });
      } else setOutcome({ ok: false, title: exitTitle(null), message: formatApiError(e).message });
    } finally {
      exitIds.release();
      void deactivateKeepAwake(AWAKE_TAG).catch(() => undefined);
      run.current = null;
      armed.current = false;
      setPhase(null);
      setPending((await loadPending(userId)).find((p) => p.scanOnId === scanOnId) ?? null);
    }
  };

  const finish = (end: ExitEnd) => {
    setOutcome(describe(end));
    if (end.kind === "answered" && end.result.status === "REFUNDED") setTrip(null);
  };

  const resend = async () => {
    if (!pending || !userId || run.current) return;
    const id = pending.payload.exit_id;
    if (busyExits.has(id)) return;
    busyExits.add(id);
    setSignalStatus({ state: "idle" });
    setPhase({ kind: "sending" });
    try {
      const out = await resendPending(
        pending,
        Date.now(),
        (p) => api.confirmExit(p),
        (p) => signExit(userId, p),
      );
      if (out.kind === "kept") {
        finish({ kind: "saved" });
        return;
      }
      await dropPending(userId, id);
      setPending(null);
      if (out.kind === "answered") finish(out);
      else if (out.kind === "refused") finish(out);
      else setOutcome({ ok: false, title: "Yêu cầu đã quá 24 giờ", message: "Yêu cầu cũ đã được bỏ." });
    } finally {
      busyExits.delete(id);
      setPhase(null);
    }
  };

  const sendRating = async (crowd: "LOW" | "MEDIUM" | "HIGH") => {
    if (!outcome?.result?.scan_off_id) return;
    try {
      await api.rateTrip(outcome.result.scan_off_id, { crowd });
      Alert.alert("Cảm ơn", "Đã ghi nhận đánh giá độ đông chuyến xe.");
    } catch (e) {
      Alert.alert("Chưa gửi được đánh giá", formatApiError(e).message);
    }
  };

  const left = first ? Math.max(0, Math.ceil(params.countdown_seconds - (now - first.startedAt) / 1000)) : null;
  const nearest = first ? nearestStopAfter(stops, boardSeq, first.fix) : null;
  const phaseText =
    phase?.kind === "waiting_stop"
      ? "Đang chờ tới trạm"
      : phase?.kind === "measuring"
        ? "Đang đo vị trí…"
        : phase?.kind === "countdown"
          ? "Đứng gần trạm và giữ app mở"
          : phase?.kind === "waiting"
            ? "Xe còn đỗ gần bạn, giữ app mở"
            : phase?.kind === "offline"
              ? "Mất mạng, đang đo tiếp"
              : "Đang gửi…";
  const phaseNote =
    phase?.kind === "waiting_stop"
      ? "Giữ app mở. Khi xe tới gần trạm, ứng dụng tự đếm để xác nhận xuống."
      : phase?.kind === "countdown"
        ? "Không đúng trạm? Hủy rồi bấm lại khi sắp xuống hoặc đã xuống."
        : phase?.kind === "waiting"
          ? "Xe đi hoặc bạn đi khỏi xe là được hoàn tiền ngay."
          : phase?.kind === "offline"
            ? "Ứng dụng sẽ gửi khi có mạng."
            : "";
  const signalText =
    signalStatus.state === "sending"
      ? "Đang báo tới xe…"
      : signalStatus.state === "delivered"
        ? signalStatus.stop
          ? `Đã báo tới xe · ${signalStatus.stop.name}`
          : "Đã báo tới xe"
        : signalStatus.state === "failed"
          ? "Chưa báo được tới xe"
          : null;

  const back = () => router.back();
  const start = () => void (pending ? resend() : confirmExit());
  const guide = `Bấm khi sắp xuống hoặc vừa xuống. Tới trạm, đứng trong ${params.radius_m} m quanh trạm và giữ app mở ${params.countdown_seconds} giây.`;
  const action = <Button label={pending ? "Gửi lại yêu cầu đã lưu" : "Xuống xe"} onPress={start} />;

  // H4, H6: đang đếm hoặc đang chờ xe rời trạm
  if (running) {
    const waiting = phase?.kind === "waiting" || phase?.kind === "offline";
    const waitLeft = waitFrom === null ? params.wait_seconds : Math.max(0, Math.ceil(params.wait_seconds - (now - waitFrom) / 1000));
    const big = waiting
      ? `${Math.floor(waitLeft / 60)}:${String(waitLeft % 60).padStart(2, "0")}`
      : left === null
        ? "…"
        : String(left);
    const total = waiting ? params.wait_seconds : params.countdown_seconds;
    const progress = waiting ? waitLeft / total : (left ?? total) / total;
    return (
      <Dark title={waiting ? "Chờ xe rời trạm" : "Đang xác nhận"}>
        <GlassPanel radius={48} style={styles.glass}>
          {nearest ? (
            <>
              <Txt size={14} color={colors.trangNga}>Xuống tại</Txt>
              <Txt weight="number" size={30} color={colors.vangDong} align="center">{nearest.name}</Txt>
            </>
          ) : null}
          <Ring progress={progress} value={big} unit={waiting ? "còn lại" : "giây"} />
        </GlassPanel>
        <Txt weight="bold" size={17} color={colors.trangNga} align="center">{phaseText}</Txt>
        <Txt size={14} color={colors.trangNga} align="center">{phaseNote}</Txt>
        {signalText ? (
          <View style={styles.signalPill}>
            <Txt weight="semibold" size={13} color={signalStatus.state === "delivered" ? colors.vangDong : colors.trangNga} align="center">
              {signalText}
            </Txt>
          </View>
        ) : null}
        <View style={styles.bottom}>
          <Button label="Hủy" variant="onDark" onPress={() => run.current?.abort()} />
        </View>
      </Dark>
    );
  }

  // H5: đã hoàn tiền
  const r = outcome?.result;
  if (outcome && r?.status === "REFUNDED") {
    return (
      <SheetScreen
        header={<Header title="Đã xác nhận xuống" />}
        top={
          <View style={styles.pad}>
            <GlassPanel drum radius={48} style={styles.glass}>
              <View style={styles.tick}>
                <Icon name="check" size={30} color={colors.trangNga} />
              </View>
              <Txt weight="number" size={46} color={colors.vangDong} align="center">
                Hoàn {formatMoney(r.refund_amount ?? 0)}
              </Txt>
            </GlassPanel>
          </View>
        }
        footer={<Button label="Xong" onPress={back} />}
      >
        {routeRef ? <InfoRow label="Tuyến" value={routeRef} /> : null}
        {r.stop_off ? <InfoRow label="Xuống tại" value={r.stop_off.name} /> : null}
        {r.stops_traveled != null ? <InfoRow label="Số trạm" value={String(r.stops_traveled)} /> : null}
        {r.final_fare != null ? <InfoRow label="Giá chuyến" value={formatMoney(r.final_fare)} /> : null}
        {r.original_fare != null ? <InfoRow label="Đã thu khi lên" value={formatMoney(r.original_fare)} /> : null}
        {r.scan_off_id ? (
          <View style={styles.rate}>
            <Txt size={14} weight="semibold">Xe lúc nãy có đông không?</Txt>
            <View style={styles.row}>
              <Button compact label="Vắng" variant="outline" onPress={() => void sendRating("LOW")} style={styles.flex} />
              <Button compact label="Vừa" variant="outline" onPress={() => void sendRating("MEDIUM")} style={styles.flex} />
              <Button compact label="Đông" variant="outline" onPress={() => void sendRating("HIGH")} style={styles.flex} />
            </View>
          </View>
        ) : null}
      </SheetScreen>
    );
  }

  // J5–J7 và các kết quả khác
  if (outcome) {
    return (
      <Dark title={outcome.ok ? "Đã ghi nhận" : "Chưa xác nhận được"}>
        <GlassPanel radius={48} style={styles.result}>
          <View style={styles.pin}>
            <Icon name={outcome.ok ? "check" : "pin"} size={40} color={colors.vangDong} />
          </View>
          <Txt weight="bold" size={26} color={colors.trangNga}>{outcome.title}</Txt>
          <Txt size={15} color={colors.trangNga}>{outcome.message}</Txt>
        </GlassPanel>
        {signalStatus.state === "failed" ? (
          <View style={styles.signalPill}>
            <Txt weight="semibold" size={13} color={colors.trangNga} align="center">{signalText}</Txt>
          </View>
        ) : null}
        <View style={styles.bottom}>
          {outcome.openSettings ? <Button label="Mở cài đặt" variant="onDark" onPress={() => void Linking.openSettings()} /> : null}
          {outcome.ok ? (
            <Button label="Xong" variant="accent" onPress={back} />
          ) : (
            <View style={styles.row}>
              <Button label="Để sau" variant="onDark" onPress={back} style={styles.flex} />
              <Button label="Thử lại" variant="accent" onPress={start} style={styles.wide} />
            </View>
          )}
        </View>
      </Dark>
    );
  }

  return (
    <SheetScreen header={<Header title="Chuyến đang đi" onBack={back} />}>
      <View style={styles.content}>
        {trip ? (
          <View style={styles.card}>
            <Txt weight="bold" size={18}>Tuyến {trip.route.ref} · {trip.route.name}</Txt>
            <Txt size={14} color={colors.chuPhu}>Đã thu tối đa: {formatMoney(trip.fare_charged)}</Txt>
            {trip.board_stop ? <Txt size={13} color={colors.chuPhu}>Trạm lên: {trip.board_stop.name}</Txt> : null}
            {staleAt ? (
              <Txt size={12} color={colors.chuPhu}>Đang mất mạng · cập nhật lúc {dayTimeLabel(new Date(staleAt).toISOString())}</Txt>
            ) : null}
            {!trip.exit_methods.includes("APP") ? (
              <Txt size={13}>Tuyến này xác nhận xuống bằng đầu đọc ở cửa ra, không xác nhận trên ứng dụng.</Txt>
            ) : (
              <>
                <Txt size={13} color={colors.chuPhu}>{guide}</Txt>
                {__DEV__ ? (
                  <Button
                    label={useDevFakeGps ? "Vị trí giả (DEV): BẬT" : "Vị trí giả (DEV): TẮT"}
                    variant="outline"
                    onPress={() => setUseDevFakeGps((v) => !v)}
                  />
                ) : null}
                {action}
              </>
            )}
          </View>
        ) : loading ? (
          <Txt color={colors.chuPhu}>Đang tải chuyến đi…</Txt>
        ) : (
          <>
            {loadError ? (
              <>
                <Txt color={colors.tuChoi}>{loadError}</Txt>
                <Button label="Thử lại" variant="outline" onPress={() => void load()} />
              </>
            ) : null}
            <View style={styles.card}>
              <Txt weight="bold" size={18}>Lên xe lúc máy trên xe mất mạng?</Txt>
              <Txt size={13} color={colors.chuPhu}>
                Ứng dụng chưa thấy chuyến đang đi. Bạn vẫn xác nhận xuống được, tiền hoàn khi xe đồng bộ.
              </Txt>
              <Txt size={13} color={colors.chuPhu}>{guide}</Txt>
              {action}
            </View>
          </>
        )}
      </View>
    </SheetScreen>
  );
}

/** Màn nền xanh toàn phần (H4, H6, J5–J7). */
function Dark({ title, children }: { title: string; children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <Backdrop />
      <Header title={title} />
      <ScrollView contentContainerStyle={[styles.dark, { paddingBottom: insets.bottom + 16 }]}>{children}</ScrollView>
    </View>
  );
}

function Ring({ progress, value, unit }: { progress: number; value: string; unit: string }) {
  const length = 2 * Math.PI * 100;
  return (
    <View style={styles.ring}>
      <Svg width={212} height={212} style={StyleSheet.absoluteFill}>
        <Circle cx={106} cy={106} r={100} stroke={colors.matMang} strokeWidth={8} fill="none" />
        <Circle
          cx={106}
          cy={106}
          r={100}
          stroke={colors.vangDong}
          strokeWidth={8}
          fill="none"
          strokeDasharray={`${length * Math.max(0, Math.min(1, progress))} ${length}`}
          transform="rotate(-90 106 106)"
        />
      </Svg>
      <Txt weight="number" size={72} color={colors.trangNga} maxFontSizeMultiplier={1.1}>{value}</Txt>
      <Txt size={15} color={colors.trangNga}>{unit}</Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  dark: { flexGrow: 1, paddingHorizontal: 14, gap: 14 },
  bottom: { flexGrow: 1, justifyContent: "flex-end", gap: 10, paddingTop: 12 },
  pad: { paddingHorizontal: 14, paddingBottom: 14 },
  glass: { alignItems: "center", gap: 8, paddingVertical: 24 },
  result: { gap: 14, paddingVertical: 48, minHeight: 380, justifyContent: "center" },
  pin: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.xanhXeBuyt, alignItems: "center", justifyContent: "center" },
  tick: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.hopLe, alignItems: "center", justifyContent: "center" },
  ring: { width: 212, height: 212, alignItems: "center", justifyContent: "center" },
  rate: { gap: 8, marginTop: 14, padding: 14, borderRadius: radii.button, backgroundColor: colors.khoiNen },
  row: { flexDirection: "row", gap: 8 },
  signalPill: { alignSelf: "center", paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.matMang },
  flex: { flex: 1 },
  wide: { flex: 1.7 },
  content: { gap: 12, paddingBottom: 24 },
  card: {
    borderWidth: 1,
    borderColor: colors.duongKe,
    borderRadius: radii.input,
    padding: 14,
    gap: 8,
    backgroundColor: colors.trangNga,
  },
});
