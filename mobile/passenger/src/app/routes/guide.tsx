import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, Vibration, View } from "react-native";
import * as Location from "expo-location";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { JourneyBusLeg, RouteDetail } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, RouteBadge, Txt } from "@ticketbus/ui-mobile";
import { Backdrop, Header } from "../../features/common/ui";
import { tourOf } from "../../features/routes/tour";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../features/routes/RoutesMap";
import { usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";
import { getGuidePlan } from "../../lib/guidePlan";
import { ensureLocationReady } from "../../lib/location";
import { exitTitle, MeasureError } from "../../logic/exit";
import { buildSteps, isOnLeg, MAX_ACCURACY_M, stopsLeft, viewStep, type GuideFix, type GuideStep, type GuideView } from "../../logic/guide";
import { formatDistance } from "../../logic/journey";

const AWAKE_TAG = "guide";
const NOTICE = [0, 350, 150, 350];

/** Hướng dẫn đi theo bước bằng GPS. Vị trí chỉ dùng trên máy, không gửi đi. */
export default function GuideRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session } = usePassengerApi();
  const [plan] = useState(getGuidePlan);
  const legs = useMemo(() => plan?.option.legs ?? [], [plan]);
  const steps = useMemo(() => buildSteps(legs, plan?.destName ?? ""), [legs, plan]);

  const [index, setIndex] = useState(0);
  const [fix, setFix] = useState<GuideFix | null>(null);
  const [view, setView] = useState<GuideView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [details, setDetails] = useState<Record<string, RouteDetail>>({});
  const along = useRef(0);
  const warned = useRef(-1);
  const step: GuideStep | undefined = steps[index];
  const done = index >= steps.length;

  const go = useCallback((to: number) => {
    along.current = 0;
    setView(null);
    setIndex(to);
    Vibration.vibrate(NOTICE);
  }, []);

  // Theo dõi GPS khi màn đang mở; rời app thì dừng
  useEffect(() => {
    if (!plan || done) return undefined;
    let sub: Location.LocationSubscription | null = null;
    let run = 0;
    const stop = () => {
      run += 1;
      sub?.remove();
      sub = null;
    };
    const start = async () => {
      stop();
      const mine = run;
      try {
        await ensureLocationReady();
        const next = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 3, mayShowUserSettingsDialog: false },
          ({ coords }) =>
            setFix({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy ?? 999, speed: coords.speed }),
        );
        if (mine !== run) next.remove();
        else {
          sub = next;
          setProblem(null);
        }
      } catch (err) {
        if (mine === run) setProblem(exitTitle(err instanceof MeasureError ? err.problem : "GPS_UNAVAILABLE"));
      }
    };
    void start();
    void activateKeepAwakeAsync(AWAKE_TAG);
    let state = AppState.currentState;
    const app = AppState.addEventListener("change", (next) => {
      // Hộp thoại xin quyền chỉ làm app "inactive", không tính là rời app
      if (next === "background") stop();
      else if (next === "active" && state === "background") void start();
      if (next !== "inactive") state = next;
    });
    return () => {
      stop();
      app.remove();
      void deactivateKeepAwake(AWAKE_TAG);
    };
  }, [plan, done]);

  useEffect(() => {
    if (!fix || !step) return;
    const next = viewStep(step, fix, along.current);
    along.current = next.along;
    if (next.arrived) {
      go(index + 1);
      return;
    }
    if (next.near && warned.current !== index) {
      warned.current = index;
      Vibration.vibrate(NOTICE);
    }
    setView(next);
  }, [fix, step, index, go]);

  useEffect(() => {
    for (const leg of legs) {
      if (leg.mode !== "BUS") continue;
      const id = leg.route.id;
      withCache(`route_${id}`, () => api.getPublicRoute(id)).then(
        (r) => setDetails((prev) => ({ ...prev, [id]: r.data })),
        () => undefined,
      );
    }
  }, [api, legs]);

  const tour = useMemo(() => tourOf(legs), [legs]);
  const polylines = useMemo(
    (): MapPolyline[] =>
      legs.map((leg, i) => ({
        id: `leg-${i}`,
        color: leg.mode === "BUS" ? colors.xanhXeBuyt : colors.vangDong,
        dashed: leg.mode === "WALK",
        points: leg.path,
      })),
    [legs],
  );
  const markers = useMemo((): MapMarker[] => {
    const list = steps.flatMap((s, i): MapMarker[] => {
      const at = { id: `s${i}`, name: s.targetName, lat: s.target[0], lng: s.target[1] };
      if (s.kind === "BOARD") return [{ ...at, ref: `Lên ${s.bus.route.ref}`, kind: "STOP" }];
      if (s.kind === "RIDE") return [{ ...at, ref: "Xuống", kind: "STOP" }];
      return i === steps.length - 1 ? [{ ...at, ref: "Đến", kind: "DEST" }] : [];
    });
    return list;
  }, [steps]);

  const live = useMemo(
    () => (fix ? { ...fix, onRoute: !!step && isOnLeg(step, fix) } : null),
    [fix, step],
  );

  if (!plan) return <Redirect href="/routes/journey" />;

  const left = step?.kind === "RIDE" ? ridingStops(step.bus, details[step.bus.route.id], view?.along ?? 0) : 0;
  const weak = !!fix && fix.accuracy > MAX_ACCURACY_M;

  return (
    <View style={styles.screen}>
      <Backdrop />
      <Header title={done ? "Đã tới nơi" : `Bước ${index + 1} trên ${steps.length}`} onBack={() => router.back()} />
      <View style={styles.map}>
        <RoutesMap height="fill" markers={markers} polylines={polylines} tour={tour} playLeg={done ? -1 : step.leg} waiting={!done && step.kind === "BOARD"} live={live} follow={follow} />
        {fix && !done ? (
          <View style={styles.follow}>
            <Button compact variant={follow ? "accent" : "soft"} label={follow ? "Đang theo tôi" : "Theo vị trí tôi"} onPress={() => setFollow((v) => !v)} />
          </View>
        ) : null}
      </View>

      <View style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>
        {done ? (
          <>
            <Txt weight="bold" size={22}>Bạn đã tới {plan.destName}</Txt>
            <Button label="Xong" onPress={() => router.back()} />
          </>
        ) : (
          <>
            <View style={styles.title} accessibilityLiveRegion="polite">
              {step.kind !== "WALK" ? <RouteBadge refCode={step.bus.route.ref} large /> : null}
              <View style={styles.flex}>
                <Txt weight="bold" size={20}>{titleOf(step, view)}</Txt>
                <Txt size={15} color={colors.chuPhu}>{noteOf(step, view, left)}</Txt>
              </View>
            </View>

            {problem ? (
              <View style={styles.warn}>
                <Txt size={14}>{problem}. Bạn vẫn tự chuyển bước được bằng nút bên dưới.</Txt>
                <Button compact variant="outline" label="Mở cài đặt" onPress={() => void Linking.openSettings()} />
              </View>
            ) : !fix ? (
              <Txt size={14} color={colors.chuPhu}>Đang tìm vị trí của bạn…</Txt>
            ) : weak ? (
              <Txt size={14} color={colors.chuPhu}>GPS đang yếu, app chưa tự chuyển bước.</Txt>
            ) : null}

            {step.kind === "BOARD" && session ? <Button variant="accent" label="Mở mã lên xe" onPress={() => router.push("/qr")} /> : null}
            {step.kind === "RIDE" && session && step.bus.fare.on_board > step.bus.fare.expected ? (
              <Button variant="accent" label="Xác nhận xuống để được hoàn tiền" onPress={() => router.push("/exit-confirm")} />
            ) : null}
            <View style={styles.row}>
              {index > 0 ? (
                <View style={styles.flex}>
                  <Button variant="outline" label="Bước trước" onPress={() => go(index - 1)} />
                </View>
              ) : null}
              <View style={styles.flex}>
                <Button label={NEXT_LABEL[step.kind]} onPress={() => go(index + 1)} />
              </View>
            </View>
          </>
        )}
      </View>
    </View>
  );
}

const NEXT_LABEL: Record<GuideStep["kind"], string> = { WALK: "Tôi đã tới", BOARD: "Tôi đã lên xe", RIDE: "Tôi đã xuống xe" };

function titleOf(step: GuideStep, view: GuideView | null): string {
  if (step.kind === "WALK") return step.toStop ? `Đi bộ tới trạm ${step.targetName}` : `Đi bộ tới ${step.targetName}`;
  if (step.kind === "BOARD") return `Chờ xe tuyến ${step.bus.route.ref}`;
  if (view?.offRoute) return "Bạn đang ở xa đường tuyến";
  return view?.near ? "Chuẩn bị xuống xe" : "Đang đi xe";
}

function noteOf(step: GuideStep, view: GuideView | null, left: number): string {
  if (step.kind === "WALK") return view ? `Còn khoảng ${formatDistance(view.remaining)} theo đường chim bay` : "Đường vẽ trên bản đồ là hướng đi, không phải lối đi thật";
  if (step.kind === "BOARD") return `Tại trạm ${step.targetName}. Xem đúng số tuyến và hướng xe trước khi lên.`;
  if (view?.offRoute) return "Kiểm tra lại số tuyến và hướng xe. Lên nhầm thì xuống trạm gần nhất rồi tìm đường lại.";
  const where = `Xuống tại ${step.targetName}`;
  return left ? `${where}, còn ${left} trạm` : where;
}

function ridingStops(leg: JourneyBusLeg, route: RouteDetail | undefined, along: number): number {
  const stops = route?.directions.find((d) => d.direction === leg.direction)?.stops ?? [];
  const mine = stops.filter((s) => s.seq > leg.from_stop.seq && s.seq <= leg.to_stop.seq);
  return mine.length ? stopsLeft(leg.path, mine.map((s) => [s.lat, s.lng]), along) : 0;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  flex: { flex: 1 },
  map: { flex: 1 },
  follow: { position: "absolute", right: 14, top: 14 },
  panel: {
    gap: 12,
    padding: 22,
    marginTop: -24,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
  },
  title: { flexDirection: "row", alignItems: "center", gap: 14 },
  warn: { gap: 8 },
  row: { flexDirection: "row", gap: 10 },
});
