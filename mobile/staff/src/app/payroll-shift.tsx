import React, { useCallback } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, GlassPanel, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { ListRow, Loading } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useStaffApi } from "../lib/staffApi";
import {
  counterMarks,
  formatHours,
  PAYROLL_DISCLAIMER,
  payrollAmountText,
  payrollDetail,
  payrollFormula,
  payrollTitle,
  toneFor,
  tripRows,
  type BadgeKind,
} from "../lib/staffLogic";

/** S2 (ca trên xe: từng chuyến) & S4 (ca quầy: giờ mở, kết ca). */
export default function PayrollShiftScreen() {
  const { id, month } = useLocalSearchParams<{ id: string; month: string }>();
  const { api, session } = useStaffApi();

  const load = useCallback(async () => {
    const [pay, trips] = await Promise.all([api.getStaffPayroll(month), api.listStaffTrips(month)]);
    return { line: pay.items.find((x) => x.assignment_id === id) ?? null, trips };
  }, [api, id, month]);
  const { data, error, loading } = useLoad(load);
  const line = data?.line;

  const rows: Array<{ key: string; label: string; badge: { label: string; tone: BadgeKind } | null }> = !line
    ? []
    : line.role === "CASHIER"
      ? [
          ...counterMarks(line).map((m) => ({ key: m.label, label: m.label, badge: m.badge })),
          { key: "total", label: "Tổng thời gian", badge: { label: formatHours(line.hours), tone: "trungTinh" } },
        ]
      : tripRows(data!.trips.items, data!.trips.planned_not_run, id).map((t) => ({
          key: t.key,
          label: `${t.time}, chiều ${t.direction === "OUT" ? "đi" : "về"}`,
          badge: t.badge,
        }));

  return (
    <StaffShell
      title={line ? `Ca ${payrollTitle(line)}` : "Chi tiết ca"}
      tone={toneFor(session?.roles ?? [], line?.role)}
      showBack
      showTabs={false}
      headerContent={
        line ? (
          <GlassPanel style={styles.hero} radius={36}>
            <Txt weight="number" size={44} color={colors.vangDong} numberOfLines={1} adjustsFontSizeToFit>
              {payrollAmountText(line)}
            </Txt>
            <Txt size={15} color={colors.trangNga}>
              {line.sync_pending && line.trips_count === 0 ? payrollDetail(line, false).text : payrollFormula(line)}
            </Txt>
          </GlassPanel>
        ) : null
      }
    >
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Alert tone="chan" title="Không tải được ca" message={error} /> : null}
        {loading && !data ? <Loading /> : null}
        {data && !line ? <Alert title="Không tìm thấy ca này trong bảng tạm tính" /> : null}
        {line?.sync_pending ? (
          <Alert title="Đang chờ đồng bộ" message="Máy soát vé chưa gửi hết dữ liệu, có chuyến chưa hiện." />
        ) : null}
        <View>
          {rows.map((r) => (
            <ListRow key={r.key}>
              <Txt size={16} color={colors.muc} style={{ flex: 1 }}>
                {r.label}
              </Txt>
              {r.badge ? <StatusBadge tone={r.badge.tone} label={r.badge.label} /> : null}
            </ListRow>
          ))}
        </View>
        <Alert title={PAYROLL_DISCLAIMER} />
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  hero: { padding: 22, gap: 6 },
});
