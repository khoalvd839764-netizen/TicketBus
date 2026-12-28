import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PublicStops, RouteCrowding, RouteSummary } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, Button, RouteBadge, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { MessageView, TAB_BAR_SPACE } from "../../../features/common/ui";
import { formatMoney } from "../../../features/home/money";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../../features/routes/RoutesMap";
import { formatApiError, usePassengerApi } from "../../../lib/api";
import { withCache, withDailyCache } from "../../../lib/fileStore";
import { formatDistance } from "../../../logic/journey";
import { askIfNeeded } from "../../../logic/permission";
import { filterRoutes, matchedStopOf, nearestStopOf, sortRoutesByNearest, type NamedStop } from "../../../logic/routes";
import { dayTimeLabel } from "../../../logic/time";

const CROWD_TONE = { LOW: "tot", MEDIUM: "cho", HIGH: "xau", UNKNOWN: "trungTinh" } as const;

/** M1, M4 · Bản đồ và tìm tuyến (chạy được cả khi chưa đăng nhập). */
export default function RoutesListRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session } = usePassengerApi();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [crowdingMap, setCrowdingMap] = useState<Record<string, RouteCrowding>>({});
  const [routeCenters, setRouteCenters] = useState<Record<string, { lat: number; lng: number }>>({});
  const [routeStops, setRouteStops] = useState<Record<string, NamedStop[]>>({});
  const [publicStops, setPublicStops] = useState<PublicStops | null>(null);
  const [routeShapes, setRouteShapes] = useState<Record<string, Array<[number, number]>>>({});
  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [locDenied, setLocDenied] = useState(false);
  const [locCanAskAgain, setLocCanAskAgain] = useState(true);
  const [locError, setLocError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    withDailyCache("stops", () => api.listPublicStops()).then(
      (res) => setPublicStops(res.data),
      () => {},
    );
    withCache("routes", () => api.listPublicRoutes()).then(
      (res) => {
        setRoutes(res.data.items);
        setOffline(res.stale);
        setUpdatedAt(dayTimeLabel(new Date(res.at).toISOString()));
        res.data.items.slice(0, 6).forEach((r) => {
          api.getRouteCrowding(r.id).then(
            (c) => setCrowdingMap((prev) => ({ ...prev, [r.id]: c })),
            () => {},
          );
          withCache(`route_${r.id}`, () => api.getPublicRoute(r.id)).then(
            (detail) => {
              const stops = detail.data.directions[0]?.stops ?? [];
              if (stops.length > 0) {
                const mid = stops[Math.floor(stops.length / 2)];
                setRouteCenters((prev) => ({ ...prev, [r.id]: { lat: mid.lat, lng: mid.lng } }));
                setRouteStops((prev) => ({ ...prev, [r.id]: stops.map((s) => ({ name: s.name, lat: s.lat, lng: s.lng })) }));
              }
            },
            () => {},
          );
          withCache(`route_shape_${r.id}_OUT`, () => api.getRouteShape(r.id, "OUT")).then(
            (sh) => {
              if (sh.data.path.length >= 2) {
                setRouteShapes((prev) => ({ ...prev, [r.id]: sh.data.path }));
              }
            },
            () => {},
          );
        });
      },
      (e) => setError(formatApiError(e).message),
    );
  }, [api]);

  useEffect(load, [load]);

  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((perm) => (perm.granted ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => {
        if (pos?.coords) {
          setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }
      })
      .catch(() => {});
  }, []);

  const requestLocation = useCallback(async () => {
    setLocating(true);
    setLocError(null);
    setLocDenied(false);
    try {
      const perm = await askIfNeeded(
        () => Location.getForegroundPermissionsAsync(),
        () => Location.requestForegroundPermissionsAsync(),
      );
      if (!perm.granted) {
        setLocDenied(true);
        setLocCanAskAgain(perm.canAskAgain);
        setLocError("Chưa cấp quyền vị trí. Bạn vẫn xem và tìm tuyến bình thường.");
        return;
      }
      const pos =
        (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null)) ??
        (await Location.getLastKnownPositionAsync().catch(() => null));
      if (pos?.coords) {
        setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      } else {
        setLocError("Chưa lấy được vị trí hiện tại. Thử lại khi ra chỗ thoáng.");
      }
    } catch {
      setLocError("Chưa lấy được vị trí hiện tại. Bạn vẫn xem và tìm tuyến bình thường.");
    } finally {
      setLocating(false);
    }
  }, []);

  const stopsByRoute = useMemo(() => {
    const out: Record<string, NamedStop[]> = { ...routeStops };
    if (publicStops) {
      for (const [rid, indices] of Object.entries(publicStops.routes)) {
        const list = indices.flatMap((i) => {
          const s = publicStops.stops[i];
          return s ? [s] : [];
        });
        if (list.length > 0) out[rid] = list;
      }
    }
    return out;
  }, [publicStops, routeStops]);

  const nearestByRoute = useMemo(() => {
    if (!userLoc) return {};
    const out: Record<string, { stop: NamedStop; distanceM: number }> = {};
    for (const r of routes) {
      const stops = stopsByRoute[r.id];
      const best = stops?.length ? nearestStopOf(stops, userLoc) : null;
      if (best) out[r.id] = best;
    }
    return out;
  }, [routes, stopsByRoute, userLoc]);

  const filtered = useMemo(() => {
    if (query.trim()) return filterRoutes(routes, query, null, stopsByRoute);
    return userLoc ? sortRoutesByNearest(routes, nearestByRoute) : routes;
  }, [routes, query, userLoc, nearestByRoute, stopsByRoute]);

  const markers: MapMarker[] = useMemo(
    () =>
      filtered.flatMap((r) => {
        const pt = routeCenters[r.id];
        return pt ? [{ id: r.id, ref: r.ref, name: r.name, lat: pt.lat, lng: pt.lng }] : [];
      }),
    [filtered, routeCenters],
  );

  const polylines: MapPolyline[] = useMemo(
    () =>
      filtered.flatMap((r) => {
        const path = routeShapes[r.id];
        return path && path.length >= 2 ? [{ id: r.id, color: colors.xanhXeBuyt, points: path }] : [];
      }),
    [filtered, routeShapes],
  );

  const searchTop = Math.max(insets.top + 8, 18);

  return (
    <View style={styles.screen}>
      <View style={styles.mapBox}>
        <RoutesMap
          markers={markers}
          polylines={polylines}
          userLocation={userLoc}
          padTop={searchTop + 120}
          onSelectRoute={(routeId) => router.push(`/routes/${routeId}`)}
        />
        <View style={[styles.searchFloat, { top: searchTop }]}>
          <TextInput value={query} onChangeText={setQuery} placeholder="Tìm số tuyến hoặc tên trạm" />
          <Button label="Tìm đường đi" compact onPress={() => router.push("/routes/journey")} />
        </View>
      </View>

      <View style={styles.sheet}>
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 22,
            paddingBottom: (session ? TAB_BAR_SPACE : BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG) + insets.bottom + 16,
          }}
        >
          <View style={styles.headRow}>
            <Txt weight="bold" size={18} style={styles.flex}>
              {userLoc ? "Tuyến sắp theo trạm gần bạn" : "Tuyến gần bạn"}
            </Txt>
            <Button
              label={locating ? "Đang tìm…" : userLoc ? "Cập nhật vị trí" : "Gần tôi"}
              compact
              variant="outline"
              disabled={locating}
              onPress={() => void requestLocation()}
            />
          </View>
          {locError ? (
            <View style={styles.errBox}>
              <Txt size={13} color={colors.chuPhu}>{locError}</Txt>
              {locDenied && !locCanAskAgain ? (
                <Button label="Mở cài đặt" compact variant="outline" onPress={() => void Linking.openSettings()} />
              ) : null}
            </View>
          ) : null}
          {updatedAt ? (
            <Txt size={12} color={colors.chuPhu}>{offline ? "Đang mất mạng · " : ""}Cập nhật lúc {updatedAt}</Txt>
          ) : null}
          {error ? (
            <View style={styles.errBox}>
              <Txt size={13} color={colors.tuChoi}>{error}</Txt>
              <Button label="Thử lại" variant="outline" onPress={load} />
            </View>
          ) : null}
          {!error && routes.length > 0 && filtered.length === 0 ? (
            <MessageView
              icon="search"
              title="Không tìm thấy tuyến"
              message="Thử gõ số tuyến hoặc tên trạm khác."
            />
          ) : null}
          {filtered.map((r) => {
            const crowd = crowdingMap[r.id];
            const nearest = nearestByRoute[r.id];
            const matchedStop = matchedStopOf(r, stopsByRoute[r.id], query);
            return (
              <Pressable key={r.id} style={styles.item} onPress={() => router.push(`/routes/${r.id}`)} accessibilityRole="button">
                <RouteBadge refCode={r.ref} />
                <View style={styles.flex}>
                  <Txt weight="bold" size={15}>{r.name}</Txt>
                  {matchedStop ? (
                    <Txt size={12} color={colors.xanhXeBuyt}>
                      Có trạm: {matchedStop.name}
                    </Txt>
                  ) : null}
                  {nearest ? (
                    <Txt numberOfLines={2} size={12} color={colors.xanhXeBuyt}>
                      Trạm gần nhất: {nearest.stop.name} · {formatDistance(Math.round(nearest.distanceM))}
                    </Txt>
                  ) : null}
                  <Txt size={13} color={colors.chuPhu}>
                    {r.fare_mode === "STOP_COUNT" ? "Theo số trạm, tối đa " : "Đồng giá "}
                    {formatMoney(r.listed_fare)}
                  </Txt>
                </View>
                {crowd && crowd.level !== "UNKNOWN" ? (
                  <StatusBadge tone={CROWD_TONE[crowd.level]} label={crowd.label} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.trangNga },
  mapBox: { position: "relative" },
  searchFloat: {
    position: "absolute",
    left: 16,
    right: 16,
    zIndex: 10,
    gap: 8,
  },
  sheet: {
    flex: 1,
    marginTop: -24,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingTop: 18,
  },
  flex: { flex: 1 },
  headRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  errBox: { gap: 8, marginTop: 8 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
});
