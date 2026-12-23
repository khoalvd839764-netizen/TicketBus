import React, { useCallback, useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { PassengerTripDetail } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { ErrorView, Header, InfoRow, LoadingView, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { methodLabel } from "../../logic/history";
import { dayTimeLabel } from "../../logic/time";
import { formatApiError, usePassengerApi } from "../../lib/api";

/** L2 · Chi tiết một chuyến. */
export default function TripDetailRoute() {
  const { scanId } = useLocalSearchParams<{ scanId: string }>();
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const [detail, setDetail] = useState<PassengerTripDetail | null>(null);
  const [error, setError] = useState<{ message: string; isOffline: boolean } | null>(null);

  const load = useCallback(async () => {
    if (!scanId) return;
    setError(null);
    try {
      setDetail(await api.getPassengerTrip(scanId));
    } catch (err) {
      setError(formatApiError(err));
    }
  }, [api, scanId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!session) return null;

  const header = <Header title={detail ? `Chuyến tuyến ${detail.route.ref}` : "Chi tiết chuyến"} onBack={() => router.back()} />;

  if (!detail) {
    return (
      <SheetScreen header={header}>
        {error ? <ErrorView message={error.message} isOffline={error.isOffline} onRetry={() => void load()} /> : <LoadingView />}
      </SheetScreen>
    );
  }

  const owing = detail.status === "DEBT";
  const sub = [dayTimeLabel(detail.boarded_at), methodLabel(detail.method)].filter(Boolean).join(", ");

  return (
    <SheetScreen
      header={header}
      footer={
        <Button
          variant="outline"
          label="Báo trừ tiền sai"
          onPress={() => router.push({ pathname: "/complaints", params: { scanId: detail.id } })}
        />
      }
      top={
        <View style={styles.top}>
          <GlassPanel radius={48} style={styles.glass}>
            <View style={styles.dot} />
            <View style={styles.text}>
              <Txt weight="bold" size={17} color={colors.trangNga}>
                Lên tại {detail.board_stop?.name ?? "trạm chưa xác định"}
              </Txt>
              <Txt size={14} color={colors.trangNga}>
                {sub}
              </Txt>
              {detail.vehicle_plate ? (
                <Txt size={14} color={colors.trangNga}>
                  Xe {detail.vehicle_plate}
                </Txt>
              ) : null}
            </View>
          </GlassPanel>
        </View>
      }
    >
      <Txt weight="bold" size={17}>
        Cách tính tiền
      </Txt>
      {detail.fare_lines.map((line, i) => (
        <InfoRow key={i} label={line.label} value={formatMoney(line.amount)} />
      ))}
      {detail.status === "PENDING" || detail.fare_charged == null ? (
        <Txt size={15} color={colors.chuPhu} style={styles.pending}>
          Chờ tính. Tiền được tính khi máy trên xe có mạng.
        </Txt>
      ) : (
        <View style={styles.total}>
          <Txt weight="bold" size={17} style={styles.text}>
            {owing ? "Tiền vé (đang nợ)" : "Thực trả"}
          </Txt>
          <Txt weight="number" size={34} color={owing ? colors.tuChoi : colors.muc}>
            {formatMoney(detail.fare_charged)}
          </Txt>
        </View>
      )}
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  top: { paddingHorizontal: 14, paddingBottom: 14 },
  glass: { flexDirection: "row", gap: 16, paddingVertical: 28 },
  dot: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.vangDong, marginTop: 4 },
  text: { flex: 1 },
  total: { flexDirection: "row", alignItems: "center", gap: 12, paddingTop: 16 },
  pending: { paddingTop: 16 },
});
