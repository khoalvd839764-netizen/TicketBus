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
import { tourOf, WALK_LINE } from "../../features/routes/tour";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../features/routes/RoutesMap";
import { PickupCard } from "../../features/routes/PickupCard";
import { usePickup } from "../../features/routes/usePickup";
import { useWalkRoute } from "../../features/routes/useWalkRoute";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";
import { getGuidePlan, setGuidePlan } from "../../lib/guidePlan";
import { ensureLocationReady } from "../../lib/location";
import { exitTitle, MeasureError } from "../../logic/exit";
import { buildSteps, isOnLeg, MAX_ACCURACY_M, stopsLeft, viewStep, type GuideFix, type GuideStep, type GuideView } from "../../logic/guide";
import { formatDistance } from "../../logic/journey";
import { arrowOf, metres, walkTitle, type WalkView } from "../../logic/walk";

const AWAKE_TAG = "guide";
const NOTICE = [0, 350, 150, 350];

/** Dẫn đường từng chặng bằng GPS. Vị trí chỉ gửi về server khi hỏi đường đi bộ, tìm lại đường và báo xe đón; server không lưu. */
export default function GuideRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session } = usePassengerApi();
  const [plan, setPlan] = useState(getGuidePlan);
  const legs = useMemo(() => plan?.option.legs ?? [], [plan]);
  const steps = useMemo(() => buildSteps(legs, plan?.destName ?? ""), [legs, plan]);

  const [index, setIndex] = useState(0);
  const [fix, setFix] = useState<GuideFix | null>(null);
  const [view, setView] = useState<GuideView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, RouteDetail>>({});
  const along = useRef(0);
  const warned = useRef(-1);
  const step: GuideStep | undefined = steps[index];
  const done = index >= steps.length;

  /** Tuyến khác cũng tới trạm xuống mà khách đã báo: có thể khách lên xe đó nên đường đi không trùng bản đồ. */
  const [others, setOthers] = useState<string[]>([]);
  const boarded = useRef(() => {});
  const pickup = usePickup(step, fix, () => boarded.current());
  const asked = pickup.active?.routes;
  useEffect(() => {
    if (asked) setOthers(asked.slice(1));
  }, [asked]);
  const walk = useWalkRoute(step, fix);
  const markBoarding = pickup.boarding;
  const go = useCallback(
    (to: number) => {
      along.current = 0;
      if (steps[to]?.kind === "RIDE" && to === index + 1) markBoarding();
      setView(null);
      setFindError(null);
      setIndex(to);
      Vibration.vibrate(NOTICE);
    },
    [steps, index, markBoarding],
  );
  // Nhân viên vừa quét vé của khách: chuyển sang bước trên xe
  boarded.current = () => go(index + 1);

  /** Đi nhầm xe hoặc quá trạm: tìm lại từ chỗ đang đứng, chọn phương án đầu. */
  const findAgain = async () => {
    if (!plan || !fix || finding) return;
    setFinding(true);
    setFindError(null);
    try {
      const res = await api.searchJourneys({ from: { lat: fix.lat, lng: fix.lng }, to: plan.dest });
      const option = res.options[0];
      if (!option) {
        setFindError("Quanh đây chưa có tuyến phù hợp. Bạn hãy xuống trạm gần nhất rồi thử lại.");
        return;
      }
      const next = { ...plan, option };
      setGuidePlan(next);
      along.current = 0;
      warned.current = -1;
      setView(null);
      setPlan(next);
      setOthers([]);
      setIndex(0);
    } catch (err) {
      setFindError(formatApiError(err).message);
    } finally {
      setFinding(false);
    }
  };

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
          ({ coords, mocked }) =>
            setFix({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy ?? 999, speed: coords.speed, mocked }),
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
        color: leg.mode === "BUS" ? colors.xanhXeBuyt : WALK_LINE,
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

  const walkRoute = walk.route;
  const walkAhead = walk.view?.ahead ?? null;
  const walkLine = useMemo(
    () => (walkRoute && step ? { leg: step.leg, path: walkRoute.path, ahead: walkAhead } : null),
    [walkRoute, walkAhead, step],
  );

  if (!plan) return <Redirect href="/routes/journey" />;

  const left = step?.kind === "RIDE" ? ridingStops(step.bus, details[step.bus.route.id], view?.along ?? 0) : 0;
  const weak = !!fix && fix.accuracy > MAX_ACCURACY_M;

  return (
    <View style={styles.screen}>
      <Backdrop />
      <Header title={done ? "Đã tới nơi" : `Bước ${index + 1} trên ${steps.length}`} onBack={() => router.back()} right={done ? undefined : { label: "Dừng", onPress: () => router.back() }} />
      <View style={styles.map}>
        <RoutesMap height="fill" markers={markers} polylines={polylines} tour={tour} playLeg={done ? -1 : step.leg} waiting={!done && step.kind === "BOARD"} live={live} follow={follow && !!live?.onRoute} walk={walkLine} onDrag={() => setFollow(false)} />
        {live?.onRoute && !done && !follow ? (
          <View style={styles.follow}>
            <Button compact variant="accent" label="Về vị trí tôi" onPress={() => setFollow(true)} />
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
              {step.kind !== "WALK" ? (
                <RouteBadge refCode={step.bus.route.ref} large />
              ) : walk.view ? (
                <View style={styles.arrow} accessible={false}>
                  <Txt weight="bold" size={26} leading={1.2} color={colors.vangDong}>{arrowOf(walk.view.next.turn)}</Txt>
                </View>
              ) : null}
              <View style={styles.flex}>
                <Txt weight="bold" size={20}>{walk.view ? walkTitle(walk.view) : titleOf(step, view)}</Txt>
                <Txt size={15} color={colors.chuPhu}>{step.kind === "WALK" ? walkNote(step, view, walk.view, !!walk.route, walk.rerouting) : noteOf(step, view, left, others)}</Txt>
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

            {step.kind === "BOARD" ? (
              <PickupCard pickup={pickup} step={step} fix={fix} signedIn={!!session} onSignIn={() => router.replace("/")} />
            ) : null}
            {step.kind === "RIDE" && view?.offRoute ? (
              <Button variant="outline" label={finding ? "Đang tìm đường…" : "Tìm đường lại từ đây"} disabled={finding} onPress={() => void findAgain()} />
            ) : null}
            {findError ? <Txt size={14} color={colors.tuChoi}>{findError}</Txt> : null}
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

function walkNote(step: GuideStep, view: GuideView | null, walk: WalkView | null, hasRoute: boolean, rerouting: boolean): string {
  if (rerouting) return "Bạn đi lệch, đang tìm đường lại…";
  if (walk) return `Tới ${step.targetName}, còn ${metres(walk.remaining)}`;
  if (hasRoute) return "Đi theo đường chấm xanh trên bản đồ";
  const straight = "Chưa có đường theo phố, bản đồ chỉ hướng thẳng";
  return view ? `${straight}. Còn khoảng ${formatDistance(view.remaining)}` : straight;
}

function noteOf(step: Exclude<GuideStep, { kind: "WALK" }>, view: GuideView | null, left: number, others: string[]): string {
  if (step.kind === "BOARD") return `Tại trạm ${step.targetName}. Xem đúng số tuyến và hướng xe trước khi lên.`;
  if (view?.offRoute && others.length) {
    return `Nếu bạn đang đi tuyến ${others.join(", ")} thì cứ ngồi tiếp, xe này cũng tới ${step.targetName}. Nếu không, xuống trạm gần nhất rồi tìm đường lại.`;
  }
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
  arrow: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.xanhDongCo, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", gap: 10 },
});
