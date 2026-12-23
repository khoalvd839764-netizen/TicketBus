import React from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import { formatShortDate, formatTimeVn, roleLabel, todayIso } from "../lib/staffLogic";

/** R2/R3/R6/R7/R8/R10/R11/R12: Ca hôm nay & Lịch cả tuần — tự đổi theo vai trò CA từ API. */
export default function ScheduleScreen() {
  const router = useRouter();
  const { online, shifts, shiftsUpdatedAt, shiftsLoading, refreshShifts } = useStaffApi();

  const today = todayIso();
  const todayShift = shifts.find((s) => s.work_date === today) ?? shifts[0] ?? null;
  const roleSubtitle = todayShift ? roleLabel(todayShift.role, todayShift.duty) : "Lịch làm việc tuần này";

  return (
    <StaffShell
      title={todayShift ? `Ca ${formatShortDate(todayShift.work_date)}` : "Lịch ca"}
      subtitle={roleSubtitle}
      headerRight={
        <Pressable hitSlop={10} onPress={() => router.push("/notifications")}>
          <Icon name="bell" size={24} color={colors.trangNga} />
        </Pressable>
      }
    >
      <ScrollView
        contentContainerStyle={styles.body}
        refreshControl={<RefreshControl refreshing={shiftsLoading} onRefresh={() => void refreshShifts()} />}
      >
        {!online ? (
          <Alert
            title="Đang mất mạng — xem lịch đã lưu"
            message={
              shiftsUpdatedAt
                ? `Cập nhật lần cuối lúc ${formatTimeVn(shiftsUpdatedAt)} ngày ${formatShortDate(shiftsUpdatedAt)}.`
                : "Chưa có dữ liệu lịch lưu trên máy."
            }
          />
        ) : shiftsUpdatedAt ? (
          <Txt size={12} color={colors.chuPhu}>
            Cập nhật lúc {formatTimeVn(shiftsUpdatedAt)}
          </Txt>
        ) : null}

        {shiftsLoading && shifts.length === 0 ? (
          <ActivityIndicator size="large" color={colors.xanhXeBuyt} />
        ) : !todayShift ? (
          <Alert title="Chưa có ca nào được phân trong tuần này" />
        ) : (
          <GlassPanel style={styles.hero}>
            <Txt weight="semibold" size={13} color={colors.vangDong}>
              {roleLabel(todayShift.role, todayShift.duty)}
            </Txt>
            <Txt weight="number" size={32} color={colors.trangNga}>
              {formatTimeVn(todayShift.start_at)} đến {formatTimeVn(todayShift.end_at)}
            </Txt>
            <Txt size={15} color={colors.trangNga}>
              {todayShift.role === "CASHIER"
                ? todayShift.counter_location || "Quầy vé"
                : `${todayShift.route_ref ? `Tuyến ${todayShift.route_ref}` : "Tuyến xe"}${
                    todayShift.vehicle_plate ? ` · ${todayShift.vehicle_plate}` : ""
                  }`}
            </Txt>
            <StatusBadge
              tone={todayShift.status === "OPEN" ? "tot" : "cho"}
              label={todayShift.status}
            />
          </GlassPanel>
        )}

        {todayShift && todayShift.role === "CREW" ? (
          <Button variant="outline" label="Xem chuyến trong ca" onPress={() => router.push("/trips")} />
        ) : null}

        <Txt weight="bold" size={17} color={colors.muc}>
          Lịch cả tuần
        </Txt>

        {shifts.map((s) => {
          const isToday = s.work_date === today;
          return (
            <View key={s.id} style={[styles.row, isToday && styles.rowToday]}>
              <View style={styles.dateBox}>
                <Txt weight="number" size={18} color={isToday ? colors.vangDong : colors.muc}>
                  {formatShortDate(s.work_date)}
                </Txt>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt weight="number" size={16} color={isToday ? colors.trangNga : colors.muc}>
                  {formatTimeVn(s.start_at)} đến {formatTimeVn(s.end_at)}
                </Txt>
                <Txt size={13} color={isToday ? colors.trangNga : colors.chuPhu}>
                  {roleLabel(s.role, s.duty)} ·{" "}
                  {s.role === "CASHIER"
                    ? s.counter_location || "Quầy vé"
                    : s.route_ref
                      ? `Tuyến ${s.route_ref}`
                      : "Ca xe"}
                </Txt>
              </View>
            </View>
          );
        })}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  hero: { padding: 20, gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  rowToday: {
    backgroundColor: colors.xanhDongCo,
    borderColor: colors.xanhDongCo,
  },
  dateBox: { minWidth: 56 },
});
