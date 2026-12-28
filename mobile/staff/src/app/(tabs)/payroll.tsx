import React, { useCallback, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { badges, colors } from "@ticketbus/tokens";
import { Alert, GlassPanel, Icon, MessageView, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../../features/common/StaffShell";
import { Card, Columns, ListRow, Loading, Message, Pager, StaffScroll } from "../../features/common/parts";
import { useLoad } from "../../features/common/useLoad";
import { useStaffApi } from "../../lib/staffApi";
import {
  formatBonusLine,
  formatNextMilestone,
  formatSignedVnd,
  formatVnd,
  PAYROLL_ADJUSTMENT_LABELS,
  PAYROLL_DISCLAIMER,
  payrollAmountText,
  payrollDetail,
  payrollSummary,
  payrollTitle,
} from "../../lib/staffLogic";
import { addMonths, monthOf, monthTitle, vnDate } from "../../lib/vnTime";

/** S1/S3/S5/S6: lương tạm tính theo tháng, từng ca. Số tiền do server tính. */
export default function PayrollScreen() {
  const router = useRouter();
  const { api } = useStaffApi();
  const [month, setMonth] = useState(() => monthOf(vnDate()));
  const load = useCallback(() => api.getStaffPayroll(month), [api, month]);
  const { data, error, loading, reload } = useLoad(load);
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }, [reload]);

  const mixed = !!data && data.items.some((x) => x.role === "CASHIER") && data.items.some((x) => x.role === "CREW");
  const missingDuties =
    data?.missing_rate_duties && data.missing_rate_duties.length > 0
      ? data.missing_rate_duties
      : data
        ? [...new Set(data.items.filter((x) => x.missing_rate || x.rate === 0).map((x) => x.duty))]
        : [];
  const missingDutyText = missingDuties
    .map((d) => (d === "DRIVER" ? "Tài xế" : d === "ATTENDANT" ? "Tiếp viên" : d === "CASHIER" ? "Thu ngân" : d))
    .join(", ");

  return (
    <StaffShell title="Lương tạm tính" drum={false}>
      <StaffScroll refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}>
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
              {missingDuties.length > 0 ? (
                <Alert
                  tone="nhac"
                  title="Chưa có đơn giá cho một số ca"
                  message={`Đơn vị chưa đặt đơn giá cho chức danh: ${missingDutyText}. Các ca này chưa được cộng tiền.`}
                />
              ) : null}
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
                <>
                  {(data.bonuses && data.bonuses.length > 0) || (data.next_milestones && data.next_milestones.length > 0) ? (
                    <Card title="Thưởng theo mốc">
                      {(data.bonuses ?? []).map((b) => (
                        <ListRow key={b.rule_id}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Txt weight="semibold" size={15}>
                              {formatBonusLine(b)}
                            </Txt>
                          </View>
                          <Txt weight="number" size={20} color={colors.xanhXeBuyt}>
                            +{formatVnd(b.amount)}
                          </Txt>
                        </ListRow>
                      ))}
                      {(data.next_milestones ?? []).map((nm) => (
                        <ListRow key={`next-${nm.rule_id}`}>
                          <Txt size={14} color={colors.chuPhu}>
                            {formatNextMilestone(nm)}
                          </Txt>
                        </ListRow>
                      ))}
                    </Card>
                  ) : null}
                  {data.adjustments && data.adjustments.length > 0 ? (
                    <Card title="Khoản đã duyệt">
                      {data.adjustments.map((a) => (
                        <ListRow key={a.id}>
                          <View style={{ flex: 1, gap: 2 }}>
                            <Txt weight="semibold" size={15}>
                              {PAYROLL_ADJUSTMENT_LABELS[a.kind]}
                            </Txt>
                            <Txt size={13} color={colors.chuPhu}>
                              {a.reason}
                            </Txt>
                          </View>
                          <Txt
                            weight="number"
                            size={20}
                            color={a.amount < 0 ? badges.xau.fg : colors.muc}
                          >
                            {formatSignedVnd(a.amount)}
                          </Txt>
                        </ListRow>
                      ))}
                    </Card>
                  ) : null}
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
                </>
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
