import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { RouteCrowding, RouteSummary } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, BottomBar, Button, RouteBadge, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { TabBar } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../features/routes/RoutesMap";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";
import { dayTimeLabel } from "../../logic/time";

const CROWD_TONE = { LOW: "tot", MEDIUM: "cho", HIGH: "xau", UNKNOWN: "trungTinh" } as const;

/** M1, M4 · Bản đồ và tìm tuyến (chạy được cả khi chưa đăng nhập). */
export default function RoutesListRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session } = usePassengerApi();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [crowdingMap, setCrowdingMap] = useState<Record<string, RouteCrowding>>({});
  const [routeCenters, setRouteCenters] = useState<Record<string, { lat: number; lng: number }>>({});
  const [routeShapes, setRouteShapes] = useState<Record<string, Array<[number, number]>>>({});
  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [query, setQuery] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return routes.filter((r) => !q || r.ref.toLowerCase().includes(q) || r.name.toLowerCase().includes(q));
  }, [routes, query]);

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

  return (
    <View style={styles.screen}>
      <View style={styles.mapBox}>
        <RoutesMap
          markers={markers}
          polylines={polylines}
          userLocation={userLoc}
          onSelectRoute={(routeId) => router.push(`/routes/${routeId}`)}
        />
        <View style={[styles.searchFloat, { top: Math.max(insets.top + 8, 18) }]}>
          <TextInput value={query} onChangeText={setQuery} placeholder="Tìm số tuyến hoặc tên trạm" />
          <Button label="Tìm đường đi" compact onPress={() => router.push("/routes/journey")} />
        </View>
      </View>

      <View style={styles.sheet}>
        <View style={styles.handle} />
        <ScrollView
          contentContainerStyle={{
            paddingHorizontal: 22,
            paddingBottom: BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG + insets.bottom + 16,
          }}
        >
          <Txt weight="bold" size={18}>Tuyến gần bạn</Txt>
          {updatedAt ? (
            <Txt size={12} color={colors.chuPhu}>{offline ? "Đang mất mạng · " : ""}Cập nhật lúc {updatedAt}</Txt>
          ) : null}
          {error ? (
            <View style={styles.errBox}>
              <Txt size={13} color={colors.tuChoi}>{error}</Txt>
              <Button label="Thử lại" variant="outline" onPress={load} />
            </View>
          ) : null}
          {filtered.map((r) => {
            const crowd = crowdingMap[r.id];
            return (
              <Pressable key={r.id} style={styles.item} onPress={() => router.push(`/routes/${r.id}`)} accessibilityRole="button">
                <RouteBadge refCode={r.ref} />
                <View style={styles.flex}>
                  <Txt weight="bold" size={15}>{r.name}</Txt>
                  <Txt size={13} color={colors.chuPhu}>
                    {r.fare_mode === "STOP_COUNT" ? "Theo số trạm, tối đa " : "Đồng giá "}
                    {formatMoney(r.listed_fare)}
                  </Txt>
                </View>
                {crowd ? (
                  <StatusBadge tone={CROWD_TONE[crowd.level]} label={crowd.label} />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {session ? (
        <TabBar active="routes" />
      ) : (
        <View style={styles.bar}>
          <BottomBar
            items={[
              { key: "routes", label: "Tuyến", icon: "pin" },
              { key: "login", label: "Đăng nhập", icon: "user" },
            ]}
            activeKey="routes"
            onSelect={(key) => key === "login" && router.replace("/")}
            bottomInset={insets.bottom}
          />
        </View>
      )}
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
  },
  sheet: {
    flex: 1,
    marginTop: -24,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingTop: 12,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.duongKe,
    alignSelf: "center",
    marginBottom: 12,
  },
  flex: { flex: 1 },
  errBox: { gap: 8, marginTop: 8 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
