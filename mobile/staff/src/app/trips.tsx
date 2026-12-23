import React, { useCallback } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { Loading, Note } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useStaffApi } from "../lib/staffApi";
import { placeLabel, tripRows } from "../lib/staffLogic";
import { dayMonth, monthOf, monthTitle, vnDate } from "../lib/vnTime";

/** R4: các chuyến của một ca, so với lịch dự kiến. Không có ca cụ thể thì xem cả tháng. */
export default function TripsScreen() {
  const { assignment } = useLocalSearchParams<{ assignment?: string }>();
  const { api, shifts } = useStaffApi();
  const shift = shifts.find((s) => s.id === assignment);
  const month = monthOf(shift?.work_date ?? vnDate());

  const load = useCallback(async () => {
    const [trips, me] = await Promise.all([api.listStaffTrips(month), api.getStaffMe()]);
    return { trips, openShift: me.open_shift };
  }, [api, month]);
  const { data, error, loading } = useLoad(load);

  const rows = data ? tripRows(data.trips.items, data.trips.planned_not_run, assignment) : [];
  const pending = data?.trips.sync_pending_assignments.some((id) => !assignment || id === assignment);
  const companions = shift?.companions.map((c) => c.full_name).filter(Boolean).join(", ");

  return (
    <StaffShell
      title={shift ? `Ca ${dayMonth(shift.work_date)}, ${placeLabel(shift)}` : "Các chuyến trong tháng"}
      subtitle={
        shift
          ? [shift.vehicle_plate ? `Xe ${shift.vehicle_plate}` : null, companions ? `cùng ${companions}` : null]
              .filter(Boolean)
              .join(", ")
          : monthTitle(month)
      }
      showBack
      showTabs={false}
    >
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Alert tone="chan" title="Không tải được chuyến" message={error} /> : null}
        {pending ? (
          <Alert title="Đang chờ đồng bộ" message="Máy soát vé chưa gửi hết dữ liệu, có chuyến chưa hiện." />
        ) : null}
        {loading && !data ? (
          <Loading />
        ) : data && rows.length === 0 ? (
          <Alert title="Chưa có chuyến nào" />
        ) : (
          rows.map((t) => (
            <View key={t.key} style={[styles.row, t.running && styles.rowRunning]}>
              <Txt weight="number" size={26} color={t.running ? colors.vangDong : colors.muc}>
                {t.time}
              </Txt>
              <View style={{ flex: 1 }}>
                <Txt size={16} color={t.running ? colors.trangNga : colors.muc}>
                  {t.direction === "OUT" ? "Chiều đi" : "Chiều về"}
                </Txt>
                {!assignment ? (
                  <Txt size={13} color={t.running ? colors.trangNga : colors.chuPhu}>
                    Ngày {dayMonth(t.workDate)}
                  </Txt>
                ) : null}
              </View>
              {t.badge ? <StatusBadge tone={t.badge.tone} label={t.badge.label} /> : null}
            </View>
          ))
        )}
        {data?.openShift ? <Note text="Ca đang chạy nên không xin nghỉ trên app được. Có việc gấp thì gọi điều hành." /> : null}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 14, gap: 6, paddingBottom: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14, borderRadius: 16 },
  rowRunning: { backgroundColor: colors.xanhDongCo },
});
