import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Direction, RouteCrowding, RouteDetail } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { Header, Segmented, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";
import { dayTimeLabel } from "../../logic/time";

const CROWD_TONE = { LOW: "tot", MEDIUM: "cho", HIGH: "xau", UNKNOWN: "trungTinh" } as const;

/** M2 · Chi tiết tuyến, trạm, độ đông. */
export default function RouteDetailScreen() {
  const router = useRouter();
  const { routeId } = useLocalSearchParams<{ routeId: string }>();
  const { api } = usePassengerApi();
  const [route, setRoute] = useState<RouteDetail | null>(null);
  const [direction, setDirection] = useState<Direction>("OUT");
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
  }, [api, routeId]);

  useEffect(load, [load]);

  const current = route?.directions.find((d) => d.direction === direction);
  const stops = current?.stops ?? [];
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
              <Txt size={14} color={colors.trangNga}>{route.name}</Txt>
              <Txt weight="number" size={30} color={colors.vangDong}>{formatMoney(fare)}</Txt>
              {route.fare_mode === "STOP_COUNT" ? (
                <Txt weight="semibold" size={14} color={colors.trangNga}>Cần có {formatMoney(fare)} khi lên xe</Txt>
              ) : null}
            </GlassPanel>
          </View>
        ) : null
      }
      footer={
        route ? (
          <Button
            label="Xem trước giá"
            onPress={() => router.push({ pathname: "/routes/fare-preview", params: { routeId: route.id } })}
          />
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
            <Txt size={12} color={colors.chuPhu}>Đang mất mạng · cập nhật lúc {dayTimeLabel(new Date(staleAt).toISOString())}</Txt>
          ) : null}
          {crowding || crowdingFailed ? (
            <View style={styles.crowd}>
              <Txt size={14}>Độ đông ước tính</Txt>
              <StatusBadge tone={CROWD_TONE[crowding?.level ?? "UNKNOWN"]} label={crowding?.label ?? "Chưa có thông tin"} />
            </View>
          ) : null}
          <View>
            <Txt weight="bold" size={16}>Các trạm</Txt>
            {stops.map((s, i) => (
              <View key={s.id} style={styles.stop}>
                <View style={styles.rail}>
                  <View style={styles.dot} />
                  {i < stops.length - 1 ? <View style={styles.line} /> : null}
                </View>
                <Txt size={14} style={styles.name}>{s.name}</Txt>
              </View>
            ))}
          </View>
        </View>
      ) : error ? (
        <>
          <Txt color={colors.tuChoi}>{error}</Txt>
          <Button label="Thử lại" variant="outline" onPress={load} />
        </>
      ) : (
        <Txt color={colors.chuPhu}>Đang tải thông tin tuyến…</Txt>
      )}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingBottom: 14 },
  glass: { gap: 6, paddingVertical: 20 },
  content: { gap: 12 },
  crowd: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  stop: { flexDirection: "row", gap: 14, minHeight: 38 },
  rail: { width: 16, alignItems: "center", paddingTop: 4 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.xanhXeBuyt },
  line: { flex: 1, width: 3, backgroundColor: colors.xanhXeBuyt, marginBottom: -4 },
  name: { flex: 1 },
});
