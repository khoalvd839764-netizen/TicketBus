import React from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt } from "@ticketbus/ui-mobile";
import { Sheet, Shell } from "../features/common/ui";
import { lateMinutes, plannedTrips } from "../features/trip/schedule";
import { usePosApi } from "../lib/api";
import { formatTime } from "../lib/format";

/** B5: lịch trình chuyến trong ca. */
export default function ScheduleRoute() {
  const router = useRouter();
  const { mode, session, shift, log, ref } = usePosApi();
  if (!session) return null;
  if (!shift) return <Redirect href="/" />;
  const plan = plannedTrips(mode, shift.assignment, ref.data);
  const done = (log?.trips ?? 0) - (log?.trip ? 1 : 0);

  return (
    <Shell title="Lịch trình chuyến" onBack={() => router.back()}>
      <Sheet style={styles.sheet}>
        {!plan.length ? (
          <Txt align="center" color={colors.chuPhu} style={styles.empty}>
            Chưa có lịch chạy
          </Txt>
        ) : null}
        {plan.map((t, i) => {
          const passed = i < done;
          const running = !!log?.trip && i === done;
          const late = running ? lateMinutes(t.at) : 0;
          const color = running ? colors.trangNga : passed ? colors.chuPhu : colors.muc;
          return (
            <View key={t.at} style={[styles.row, running && styles.running]}>
              <Txt weight="number" size={28} color={running ? colors.vangDong : color}>
                {formatTime(t.at)}
              </Txt>
              <View style={styles.flex}>
                <Txt weight="semibold" color={color}>
                  {t.direction === "OUT" ? "Chiều đi" : "Chiều về"}
                </Txt>
                {passed || running ? (
                  <Txt size={14} color={color}>
                    {passed ? "Đã chạy" : late ? `Đang chạy, trễ ${late} phút` : "Đang chạy"}
                  </Txt>
                ) : null}
              </View>
              {passed ? <Icon name="check" size={20} color={colors.hopLe} /> : null}
            </View>
          );
        })}
      </Sheet>
    </Shell>
  );
}

const styles = StyleSheet.create({
  sheet: { gap: 6 },
  empty: { paddingVertical: 40 },
  row: { flexDirection: "row", alignItems: "center", gap: 18, minHeight: 70, paddingHorizontal: 16, borderRadius: 18 },
  running: { backgroundColor: colors.xanhDongCo },
  flex: { flex: 1 },
});
