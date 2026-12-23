import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StaffPayrollResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import {
  currentMonthIso,
  formatShortDate,
  formatStaffError,
  formatVnd,
  PAYROLL_DISCLAIMER,
  roleLabel,
} from "../lib/staffLogic";

/** S1–S6: Lương tháng tạm tính & chi tiết từng ca. */
export default function PayrollScreen() {
  const { api } = useStaffApi();
  const [month] = useState(currentMonthIso());
  const [data, setData] = useState<StaffPayrollResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getStaffPayroll(month)
      .then((res) => {
        if (active) setData(res);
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

  const selected = data?.items.find((x) => x.assignment_id === selectedId) ?? null;

  return (
    <StaffShell title={`Tháng ${month}`} subtitle="Lương tạm tính">
      <ScrollView contentContainerStyle={styles.body}>
        {error ? <Alert tone="chan" title="Không tải được bảng lương" message={error} /> : null}

        {loading ? (
          <ActivityIndicator size="large" color={colors.xanhXeBuyt} />
        ) : data ? (
          <>
            <GlassPanel style={styles.hero}>
              <Txt weight="number" size={38} color={colors.vangDong}>
                {formatVnd(data.total_estimated_pay)}
              </Txt>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.85 }}>
                {data.items.length} ca trong tháng {data.month}
              </Txt>
            </GlassPanel>

            {/* Luôn kèm câu miễn trừ theo yêu cầu bắt buộc */}
            <Alert title={PAYROLL_DISCLAIMER} />

            {selected ? (
              <View style={styles.detailCard}>
                <Txt weight="bold" size={16} color={colors.muc}>
                  Chi tiết ca {formatShortDate(selected.work_date)}
                </Txt>
                <Txt size={14} color={colors.chuPhu}>
                  Vai trò: {roleLabel(selected.role, selected.duty)}
                </Txt>
                <Txt size={14} color={colors.chuPhu}>
                  Đơn vị tính: {selected.unit === "TRIP" ? `${selected.trips_count} chuyến` : `${selected.hours} giờ`} ×{" "}
                  {formatVnd(selected.rate)}
                </Txt>
                <Txt weight="number" size={20} color={colors.xanhXeBuyt}>
                  {formatVnd(selected.amount)}
                </Txt>
              </View>
            ) : null}

            <Txt weight="bold" size={16} color={colors.muc}>
              Từng ca
            </Txt>
            {data.items.length === 0 ? (
              <Alert title="Chưa có dữ liệu công tháng này" />
            ) : (
              data.items.map((item) => (
                <Pressable
                  key={item.assignment_id}
                  style={[styles.row, selectedId === item.assignment_id && styles.rowActive]}
                  onPress={() =>
                    setSelectedId((cur) => (cur === item.assignment_id ? null : item.assignment_id))
                  }
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt weight="semibold" size={15} color={colors.muc}>
                      {formatShortDate(item.work_date)} · {roleLabel(item.role, item.duty)}
                    </Txt>
                    <Txt size={13} color={colors.chuPhu}>
                      {item.unit === "TRIP" ? `${item.trips_count} chuyến` : `${item.hours} giờ`}
                    </Txt>
                  </View>
                  <Txt weight="number" size={17} color={colors.muc}>
                    {formatVnd(item.amount)}
                  </Txt>
                </Pressable>
              ))
            )}
          </>
        ) : null}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  hero: { padding: 22, gap: 6 },
  detailCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: colors.khoiNen,
    borderWidth: 1,
    borderColor: colors.xanhXeBuyt,
    gap: 4,
  },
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
  rowActive: {
    borderColor: colors.xanhXeBuyt,
    backgroundColor: colors.khoiNen,
  },
});
