import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { Direction, FarePreview, RouteDetail, RouteSummary } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { RoutePicker } from "../../features/common/RoutePicker";
import { StopField, StopSheet } from "../../features/common/StopPicker";
import { Header, InfoRow, Segmented, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { withCache } from "../../lib/fileStore";

/** M3, M5 · Xem trước giá (chạy được cả khi chưa đăng nhập). */
export default function FarePreviewRoute() {
  const router = useRouter();
  const { routeId: paramRouteId } = useLocalSearchParams<{ routeId?: string }>();
  const { api, session } = usePassengerApi();
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [routeId, setRouteId] = useState<string>(paramRouteId ?? "");
  const [detail, setDetail] = useState<RouteDetail | null>(null);
  const [direction, setDirection] = useState<Direction>("OUT");
  /** null = chưa chọn, lấy mặc định theo danh sách trạm của chiều. */
  const [picked, setPicked] = useState<{ from: number | null; to: number | null }>({
    from: null,
    to: null,
  });
  const [picking, setPicking] = useState<"from" | "to" | null>(null);
  const [preview, setPreview] = useState<FarePreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    withCache("routes", () => api.listPublicRoutes()).then(
      ({ data }) => {
        setRoutes(data.items);
        setRouteId((current) => current || ((data.items.find((r) => r.ref === "150") ?? data.items[0])?.id ?? ""));
      },
      (e) => setError(formatApiError(e).message),
    );
  }, [api]);

  useEffect(() => {
    setDetail(null);
    if (!routeId) return;
    withCache(`route_${routeId}`, () => api.getPublicRoute(routeId)).then(
      (r) => setDetail(r.data),
      () => undefined,
    );
  }, [api, routeId]);

  const stops = detail?.directions.find((d) => d.direction === direction)?.stops ?? [];
  const from = stops.find((s) => s.seq === picked.from) ?? stops[0];
  const after = stops.filter((s) => from && s.seq > from.seq);
  const to = after.find((s) => s.seq === picked.to) ?? after[Math.min(8, after.length - 1)];
  const fromSeq = from?.seq;
  const toSeq = to?.seq;

  useEffect(() => {
    setPreview(null);
    setError(null);
    if (!routeId || fromSeq === undefined || toSeq === undefined) return;
    let cancelled = false;
    api.getFarePreview({ route_id: routeId, direction, from_seq: fromSeq, to_seq: toSeq }).then(
      (res) => !cancelled && setPreview(res),
      (e) => !cancelled && setError(formatApiError(e).message),
    );
    return () => {
      cancelled = true;
    };
  }, [api, routeId, direction, fromSeq, toSeq]);

  const pickRoute = (id: string) => {
    setRouteId(id);
    setDirection("OUT");
    setPicked({ from: null, to: null });
  };
  const closePicker = useCallback(() => setPicking(null), []);
  const boardStops = stops.slice(0, -1);

  const back = preview && preview.exit_methods.length ? preview.max_fare - preview.final_fare : 0;

  return (
    <>
      <SheetScreen
        header={<Header title="Xem trước giá" onBack={() => router.back()} />}
        top={
          <View style={styles.top}>
            <GlassPanel radius={48} style={styles.glass}>
              <Txt size={14} color={colors.trangNga}>
                Ước tính
              </Txt>
              <Txt weight="number" size={52} color={colors.vangDong}>
                {preview ? formatMoney(preview.final_fare) : "…"}
              </Txt>
            </GlassPanel>
          </View>
        }
        footer={
          session ? (
            <Button label="Mở mã lên xe" onPress={() => router.push("/qr")} />
          ) : (
            <Button label="Đăng nhập để đi xe" onPress={() => router.replace("/")} />
          )
        }
      >
        <View style={styles.content}>
          <RoutePicker routes={routes} value={routeId} onChange={pickRoute} />
          {!detail || detail.directions.length > 1 ? (
            <Segmented
              options={[
                { value: "OUT", label: "Chiều đi" },
                { value: "BACK", label: "Chiều về" },
              ]}
              value={direction}
              onChange={(d) => {
                setDirection(d);
                setPicked({ from: null, to: null });
              }}
            />
          ) : null}
          <View style={styles.row}>
            <StopField label="Lên tại" value={from} disabled={!boardStops.length} onPress={() => setPicking("from")} />
            <StopField label="Xuống tại" value={to} disabled={!after.length} onPress={() => setPicking("to")} />
          </View>
          {error ? (
            <Txt size={13} color={colors.tuChoi}>
              {error}
            </Txt>
          ) : null}
          {preview ? (
            <View>
              {preview.lines.map((l, idx) => (
                <InfoRow key={idx} label={l.label} value={formatMoney(l.amount)} />
              ))}
              {session ? (
                <InfoRow
                  label="Ưu đãi của bạn"
                  value={preview.concession === "ELDERLY" ? "Người cao tuổi" : preview.concession === "STUDENT" ? "Học sinh, sinh viên" : "Không có"}
                />
              ) : (
                <Txt size={14}>Giá chưa tính ưu đãi. Đăng nhập để xem giá của bạn.</Txt>
              )}
              {back > 0 ? (
                <Txt size={14} weight="semibold">
                  Khi lên xe thu trước {formatMoney(preview.max_fare)}, xác nhận xuống thì hoàn {formatMoney(back)}.
                </Txt>
              ) : null}
            </View>
          ) : null}
        </View>
      </SheetScreen>
      {picking ? (
        <StopSheet
          label={picking === "from" ? "Lên tại" : "Xuống tại"}
          stops={picking === "from" ? boardStops : after}
          value={picking === "from" ? from : to}
          onChange={(seq) => setPicked((p) => ({ ...p, [picking]: seq }))}
          onClose={closePicker}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingBottom: 14 },
  glass: { alignItems: "center", paddingVertical: 18 },
  content: { gap: 12 },
  row: { flexDirection: "row", gap: 10 },
});
