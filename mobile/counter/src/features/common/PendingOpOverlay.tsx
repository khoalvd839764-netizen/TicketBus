import React from "react";
import { ActivityIndicator, Modal, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { useCounterApi } from "../../lib/counterApi";
import { formatVnd } from "../../lib/counterLogic";
import { describeResult, UNKNOWN_HINTS, type MoneyOp } from "../../lib/moneyOps";

/** Số tiền đã nhập của thao tác đang chờ (không phải số app tự tính). */
function pendingAmount(op: MoneyOp): { label: string; value: number } | null {
  switch (op.kind) {
    case "TOPUP":
      return { label: "Tiền nạp", value: op.body.amount };
    case "ISSUE":
      return { label: "Nạp ban đầu", value: op.body.initial_topup };
    case "RETURN":
      return { label: "Số định chi", value: op.body.expected_total_paid_out };
    case "RECEIVE":
      return { label: "Bạn đếm được", value: op.body.received_cash };
    default:
      return null;
  }
}

/**
 * Phủ toàn màn khi có thao tác tiền đang gửi hoặc chưa rõ kết quả: không đổi màn, đổi khách hay
 * bấm back được cho tới khi server trả lời.
 */
export function PendingOpOverlay() {
  const router = useRouter();
  const { money, session, online, retryMoney, acknowledgeMoney } = useCounterApi();

  if (!money || !session) return null;

  const amount = pendingAmount(money.op);
  const summary = money.phase === "resolved" && money.result ? describeResult(money.kind, money.result) : null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => undefined} statusBarTranslucent>
      <View style={styles.scrim}>
        <ScrollView style={styles.card} contentContainerStyle={{ gap: 14, padding: 26 }}>
          <Txt weight="bold" size={24} color={colors.muc}>
            {money.phase === "sending"
              ? "Đang gửi giao dịch"
              : money.phase === "unknown"
                ? "Đang kiểm tra giao dịch"
                : summary
                  ? "Server đã xác nhận"
                  : "Giao dịch chưa được thực hiện"}
          </Txt>
          <Txt size={16} color={colors.chuPhu}>
            {money.title}
          </Txt>

          {summary ? (
            <GlassPanel style={{ padding: 22, gap: 6 }}>
              <Txt weight="number" size={30} color={colors.vangDong}>
                {summary.title}
              </Txt>
              {summary.lines.map((line) => (
                <Txt key={line} size={16} color={colors.trangNga}>
                  {line}
                </Txt>
              ))}
            </GlassPanel>
          ) : amount ? (
            <Txt weight="number" size={30} color={colors.muc}>
              {amount.label}: {formatVnd(amount.value)}
            </Txt>
          ) : null}

          {money.phase === "sending" ? <ActivityIndicator size="large" color={colors.xanhXeBuyt} /> : null}
          {money.phase === "unknown" ? (
            <Alert tone="chan" title="Chưa rõ kết quả" message={`${UNKNOWN_HINTS[money.kind]} ${money.error ?? ""}`} />
          ) : null}
          {money.phase === "resolved" && !summary ? <Alert tone="chan" title="Lý do" message={money.error} /> : null}

          {money.phase === "unknown" ? (
            <>
              <Button
                label={online ? "Hỏi lại server (không ghi hai lần)" : "Chờ có mạng"}
                disabled={!online}
                onPress={() => void retryMoney()}
              />
            </>
          ) : null}
          {money.phase === "resolved" ? (
            <Button
              label="Đã xem, tiếp tục"
              onPress={() => {
                acknowledgeMoney();
                router.replace(money.kind === "RECEIVE" ? "/handover" : "/home");
              }}
            />
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(6,40,28,0.72)" },
  card: { width: 560, maxWidth: "92%", maxHeight: "92%", flexGrow: 0, borderRadius: 24, backgroundColor: colors.trangNga },
});
