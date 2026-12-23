import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import type { StaffTripItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import { currentMonthIso, formatShortDate, formatStaffError, formatTimeVn } from "../lib/staffLogic";

/** R4: Các chuyến trong ca / trong tháng. */
export default function TripsScreen() {
  const { api } = useStaffApi();
  const [month] = useState(currentMonthIso());
  const [items, setItems] = useState<StaffTripItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .listStaffTrips(month)
      .then((res) => {
        if (active) setItems(res.items);
      })
      .catch((err) => {
        if (active) setError(formatStaffError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, month]);

  return (
    <StaffShell title="Các chuyến trong tháng" subtitle={`Tháng ${month}`} showBack>
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Alert tone="chan" title="Không tải được chuyến" message={error} /> : null}
        {loading ? (
          <ActivityIndicator size="large" color={colors.xanhXeBuyt} />
        ) : items.length === 0 ? (
          <Alert title="Chưa có chuyến xe nào trong tháng này" />
        ) : (
          items.map((t) => (
            <View key={t.trip_id} style={styles.row}>
              <View style={{ flex: 1, gap: 2 }}>
                <Txt weight="number" size={18} color={colors.muc}>
                  {formatTimeVn(t.started_at)} · {formatShortDate(t.work_date)}
                </Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {t.route_ref ? `Tuyến ${t.route_ref}` : "Tuyến"} · {t.direction === "OUT" ? "Chiều đi" : "Chiều về"} ·{" "}
                  {t.vehicle_plate}
                </Txt>
              </View>
              <StatusBadge
                tone={t.ended_at ? "tot" : "cho"}
                label={t.ended_at ? "Đã xong" : "Đang chạy"}
              />
            </View>
          ))
        )}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 10, paddingBottom: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
});
