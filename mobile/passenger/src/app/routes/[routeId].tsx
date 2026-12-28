import React, { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Direction, PassengerNotification, RouteCrowding, RouteDetail } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, GlassPanel, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { Header, LoadingView, Segmented, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../features/routes/RoutesMap";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";
import { routeChangeNotices } from "../../logic/routes";
import { dayTimeLabel } from "../../logic/time";

const CROWD_TONE = { LOW: "tot", MEDIUM: "cho", HIGH: "xau", UNKNOWN: "trungTinh" } as const;

/** M2 · Chi tiết tuyến: đường trên bản đồ, trạm, độ đông. Mở từ Tìm đường thì đánh dấu trạm lên, trạm xuống. */
export default function RouteDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    routeId: string;
    direction?: string;
    from?: string;
    to?: string;
  }>();
  const { routeId } = params;
  const askedDirection: Direction = params.direction === "BACK" ? "BACK" : "OUT";
  const { api, session } = usePassengerApi();
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [notices, setNotices] = useState<PassengerNotification[]>([]);
  const [direction, setDirection] = useState<Direction>(askedDirection);
  const [path, setPath] = useState<Array<[number, number]>>([]);
  const [crowding, setCrowding] = useState<RouteCrowding | null>(null);
  const [crowdingFailed, setCrowdingFailed] = useState(false);
  const [staleAt, setStaleAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!routeId) return;
    setError(null);
    setCrowdingFailed(false);
    withCache(`route_${routeId}`, () => api.getPublicRoute(routeId)).then(
      (res) => {
        setRoute(res.data);
        setStaleAt(res.stale ? res.at : null);
      },
      (e) => setError(formatApiError(e).message),
    );
    api.getRouteCrowding(routeId).then(setCrowding, () => setCrowdingFailed(true));
    if (session) {
      api.listPassengerNotifications().then(
        (res) => setNotices(res.items),
        () => undefined,
      );
    } else {
      setNotices([]);
    }
  }, [api, routeId, session]);

  useEffect(load, [load]);

  useEffect(() => {
    setPath([]);
    if (!routeId) return undefined;
    let alive = true;
    // Thiếu đường thì vẫn còn danh sách trạm, không báo lỗi
    withCache(`route_shape_${routeId}_${direction}`, () => api.getRouteShape(routeId, direction)).then(
      (r) => alive && setPath(r.data.path),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api, routeId, direction]);

  const current = route?.directions.find((d) => d.direction === direction);
  const stops = useMemo(() => current?.stops ?? [], [current]);
  const trip = params.from && params.to && direction === askedDirection ? { from: Number(params.from), to: Number(params.to) } : null;
  const boardSeq = trip?.from ?? stops[0]?.seq;
  const leaveSeq = trip?.to ?? stops[stops.length - 1]?.seq;
  const markers = useMemo(
    () =>
      stops.flatMap((s): MapMarker[] => {
        if (s.seq === boardSeq)
          return [
            {
              id: "from",
              ref: trip ? "Lên" : "Đầu",
              name: s.name,
              lat: s.lat,
              lng: s.lng,
              kind: "ORIGIN",
            },
          ];
        if (s.seq === leaveSeq)
          return [
            {
              id: "to",
              ref: trip ? "Xuống" : "Cuối",
              name: s.name,
              lat: s.lat,
              lng: s.lng,
              kind: "DEST",
            },
          ];
        return [];
      }),
    [stops, boardSeq, leaveSeq, !!trip],
  );
  const polylines = useMemo((): MapPolyline[] => (path.length > 1 ? [{ id: "route", color: colors.xanhXeBuyt, points: path }] : []), [path]);
  const routeNotices = useMemo(() => (route ? routeChangeNotices(notices, route) : []), [notices, route]);
  const fare = current?.listed_fare ?? route?.listed_fare ?? 0;

  return (
    <SheetScreen
      header={<Header title={route ? `Tuyến ${route.ref}` : "Chi tiết tuyến"} onBack={() => router.back()} />}
      top={
        route ? (
          <View style={styles.top}>
            <GlassPanel radius={48} style={styles.glass}>
              <Txt weight="bold" size={16} color={colors.trangNga}>
                {route.fare_mode === "STOP_COUNT" ? "Giá theo số trạm" : "Đồng giá"}
              </Txt>
              <Txt size={14} color={colors.trangNga}>
                {route.name}
              </Txt>
              <Txt weight="number" size={30} color={colors.vangDong}>
                {formatMoney(fare)}
              </Txt>
              {route.fare_mode === "STOP_COUNT" ? (
                <Txt weight="semibold" size={14} color={colors.trangNga}>
                  Cần có {formatMoney(fare)} khi lên xe
                </Txt>
              ) : null}
            </GlassPanel>
          </View>
        ) : null
      }
      footer={
        route ? (
          <Button label="Xem trước giá" onPress={() => router.push({ pathname: "/routes/fare-preview", params: { routeId: route.id } })} />
        ) : null
      }
    >
      {route ? (
        <View style={styles.content}>
          {route.directions.length > 1 ? (
            <Segmented
              options={[
                { value: "OUT", label: "Chiều đi" },
                { value: "BACK", label: "Chiều về" },
              ]}
              value={direction}
              onChange={setDirection}
            />
          ) : null}
          {staleAt ? (
            <Txt size={12} color={colors.chuPhu}>
              Đang mất mạng · cập nhật lúc {dayTimeLabel(new Date(staleAt).toISOString())}
            </Txt>
          ) : null}
          {routeNotices.map((n) => (
            <View key={n.id} style={styles.noticeBanner}>
              <Txt weight="bold" size={14} color={colors.muc}>{n.title}</Txt>
              <Txt size={13} color={colors.muc}>{n.body}</Txt>
              <Txt size={11} color={colors.chuPhu}>{dayTimeLabel(n.created_at)}</Txt>
            </View>
          ))}
          {crowding || crowdingFailed ? (
            <View style={styles.crowd}>
              <Txt size={14}>Độ đông ước tính</Txt>
              <StatusBadge tone={CROWD_TONE[crowding?.level ?? "UNKNOWN"]} label={crowding?.label ?? "Chưa có thông tin"} />
            </View>
          ) : null}
          {polylines.length ? (
            <View style={styles.map}>
              <RoutesMap markers={markers} polylines={polylines} height={280} />
            </View>
          ) : null}
          <View>
            <Txt weight="bold" size={16}>
              Các trạm
            </Txt>
            {stops.map((s, i) => {
              const mark = trip && s.seq === trip.from ? "Lên tại đây" : trip && s.seq === trip.to ? "Xuống tại đây" : null;
              const onTrip = !trip || (s.seq >= trip.from && s.seq <= trip.to);
              return (
                <View key={s.seq} style={styles.stop}>
                  <View style={styles.rail}>
                    <View style={styles.dot} />
                    {i < stops.length - 1 ? <View style={styles.line} /> : null}
                  </View>
                  <Txt size={14} weight={mark ? "bold" : "regular"} color={onTrip ? colors.muc : colors.chuPhu} style={styles.name}>
                    {s.name}
                  </Txt>
                  {mark ? <StatusBadge tone="tot" label={mark} /> : null}
                </View>
              );
            })}
          </View>
        </View>
      ) : error ? (
        <>
          <Txt color={colors.tuChoi}>{error}</Txt>
          <Button label="Thử lại" variant="outline" onPress={load} />
        </>
      ) : (
        <LoadingView message="Đang tải thông tin tuyến" />
      )}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingBottom: 14 },
  glass: { gap: 6, paddingVertical: 20 },
  content: { gap: 12 },
  noticeBanner: {
    backgroundColor: "#FDEEC8",
    borderRadius: radii.input,
    borderLeftWidth: 4,
    borderLeftColor: colors.vangDong,
    padding: 12,
    gap: 4,
  },
  map: { borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: colors.duongKe },
  crowd: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  stop: { flexDirection: "row", gap: 14, minHeight: 38 },
  rail: { width: 16, alignItems: "center", paddingTop: 4 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.xanhXeBuyt },
  line: { flex: 1, width: 3, backgroundColor: colors.xanhXeBuyt, marginBottom: -4 },
  name: { flex: 1 },
});
