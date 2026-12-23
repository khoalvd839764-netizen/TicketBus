import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { badges, colors } from "@ticketbus/tokens";
import { Alert, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { ListRow, Loading, Pager } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { useStaffApi } from "../lib/staffApi";
import {
  formatVnd,
  PAYROLL_DISCLAIMER,
  payrollAmountText,
  payrollDetail,
  payrollSummary,
  payrollTitle,
} from "../lib/staffLogic";
import { addMonths, monthOf, monthTitle, vnDate } from "../lib/vnTime";

/** S1/S3/S5/S6: lương tạm tính theo tháng, từng ca. Số tiền do server tính. */
export default function PayrollScreen() {
  const router = useRouter();
  const { api } = useStaffApi();
  const [month, setMonth] = useState(() => monthOf(vnDate()));
  const load = useCallback(() => api.getStaffPayroll(month), [api, month]);
  const { data, error, loading } = useLoad(load);

  const mixed = !!data && data.items.some((x) => x.role === "CASHIER") && data.items.some((x) => x.role === "CREW");

  return (
    <StaffShell
      title={monthTitle(month)}
      headerContent={
        data ? (
          <GlassPanel drum style={styles.hero} radius={36}>
            <Txt weight="number" size={44} color={colors.vangDong} numberOfLines={1} adjustsFontSizeToFit>
              {formatVnd(data.total_estimated_pay)}
            </Txt>
            <Txt size={14} color={colors.trangNga}>
              {payrollSummary(data.items)}
            </Txt>
          </GlassPanel>
        ) : null
      }
    >
      <ScrollView contentContainerStyle={styles.body}>
        {/* Luôn kèm câu tạm tính, kể cả khi chưa tải được số */}
        <Alert title={PAYROLL_DISCLAIMER} />
        <Pager
          label={monthTitle(month)}
          onPrev={() => setMonth(addMonths(month, -1))}
          onNext={() => setMonth(addMonths(month, 1))}
        />
        {error ? <Alert tone="chan" title="Không tải được lương" message={error} /> : null}

        {loading && !data ? (
          <Loading />
        ) : data ? (
          <>
            <Txt weight="bold" size={17} color={colors.muc}>
              Từng ca
            </Txt>
            {data.items.length === 0 ? <Alert title="Chưa có dữ liệu công tháng này" /> : null}
            <View>
              {[...data.items].reverse().map((x) => {
                const detail = payrollDetail(x, mixed);
                const amount = payrollAmountText(x);
                return (
                  <ListRow
                    key={x.assignment_id}
                    onPress={() =>
                      router.push({ pathname: "/payroll-shift", params: { id: x.assignment_id, month } })
                    }
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt weight="semibold" size={16} color={colors.muc}>
                        {payrollTitle(x)}
                      </Txt>
                      <Txt size={14} color={detail.pending ? badges.cho.fg : colors.chuPhu}>
                        {detail.text}
                      </Txt>
                    </View>
                    <Txt
                      weight={amount === "Chưa có" ? "semibold" : "number"}
                      size={amount === "Chưa có" ? 15 : 22}
                      color={amount === "Chưa có" ? colors.chuPhu : colors.muc}
                    >
                      {amount}
                    </Txt>
                  </ListRow>
                );
              })}
            </View>
          </>
        ) : null}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  hero: { padding: 22, gap: 6 },
});
