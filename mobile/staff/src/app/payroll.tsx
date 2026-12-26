import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { badges, colors } from "@ticketbus/tokens";
import { Alert, GlassPanel, Icon, MessageView, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { Card, Columns, ListRow, Loading, Message, Pager, StaffScroll } from "../features/common/parts";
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
  const { data, error, loading, reload } = useLoad(load);

  const mixed = !!data && data.items.some((x) => x.role === "CASHIER") && data.items.some((x) => x.role === "CREW");

  return (
    <StaffShell title="Lương tạm tính" drum={false}>
      <StaffScroll>
        <Columns
          left={
            <>
              <Card>
                <Pager
                  label={monthTitle(month)}
                  onPrev={() => setMonth(addMonths(month, -1))}
                  onNext={() => setMonth(addMonths(month, 1))}
                />
              </Card>
              {data ? (
                <GlassPanel drum style={styles.hero} radius={48}>
                  <Txt weight="number" size={52} color={colors.vangDong} leading={1.12} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.15}>
                    {formatVnd(data.total_estimated_pay)}
                  </Txt>
                  <Txt size={14} color={colors.trangNga}>
                    {payrollSummary(data.items)}
                  </Txt>
                  {/* Luôn kèm câu tạm tính; khi chưa có số thì hiện dải nhắc bên dưới */}
                  <Txt weight="semibold" size={13} color={colors.vangDong}>
                    {PAYROLL_DISCLAIMER}
                  </Txt>
                </GlassPanel>
              ) : (
                <Alert title={PAYROLL_DISCLAIMER} />
              )}
            </>
          }
          right={
            <>
              {error ? (
                <Message icon="warn" title="Không tải được lương" message={error} actionLabel="Thử lại" onAction={() => void reload()} />
              ) : null}
              {loading && !data ? (
                <Loading />
              ) : data ? (
                <Card title="Từng ca">
                  {data.items.length === 0 ? <MessageView icon="money" title="Chưa có dữ liệu công tháng này" /> : null}
                  {[...data.items].reverse().map((x) => {
                    const detail = payrollDetail(x, mixed);
                    const amount = payrollAmountText(x);
                    return (
                      <ListRow
                        key={x.assignment_id}
                        onPress={() => router.push({ pathname: "/payroll-shift", params: { id: x.assignment_id, month } })}
                      >
                        <View style={{ flex: 1, gap: 2 }}>
                          <Txt weight="semibold" size={15}>
                            {payrollTitle(x)}
                          </Txt>
                          <Txt size={13} color={detail.pending ? badges.cho.fg : colors.chuPhu}>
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
                        <Icon name="chev" size={18} color={colors.chuPhu} />
                      </ListRow>
                    );
                  })}
                </Card>
              ) : null}
            </>
          }
        />
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  hero: { padding: 24, gap: 8, minHeight: 220, justifyContent: "flex-end" },
});
