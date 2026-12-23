import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterLookupReason } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { LOOKUP_REASON_LABELS, LOOKUP_REASON_SUBTITLES } from "../lib/counterLogic";

const REASONS: Array<{ reason: CounterLookupReason; icon: IconName }> = [
  { reason: "TOPUP", icon: "money" },
  { reason: "CARD_ISSUE_REPLACE", icon: "nfc" },
  { reason: "REPORT_LOST", icon: "lock" },
  { reason: "CARD_RETURN", icon: "redo" },
  { reason: "CONCESSION", icon: "ticket" },
  { reason: "COMPLAINT", icon: "warn" },
];

/** V4: Chọn lý do phục vụ là bước bắt buộc đầu tiên. */
export default function CounterHomeScreen() {
  const router = useRouter();
  const { shift, setSelectedReason, resetCustomerFlow, online } = useCounterApi();

  if (!shift) {
    return <Redirect href="/open-shift" />;
  }

  const pickReason = (reason: CounterLookupReason) => {
    resetCustomerFlow();
    setSelectedReason(reason);
    if (reason === "CARD_ISSUE_REPLACE") {
      router.push("/issue-card");
      return;
    }
    router.push("/lookup");
  };

  return (
    <CounterShell
      title="Khách cần gì?"
      subtitle="Chọn lý do trước, rồi mới tìm khách. Lý do được ghi nhật ký."
    >
      <ScrollView contentContainerStyle={styles.grid}>
        {REASONS.map(({ reason, icon }) => {
          const disabled = !online && (reason === "TOPUP" || reason === "CARD_ISSUE_REPLACE" || reason === "CARD_RETURN");
          return (
            <Pressable
              key={reason}
              disabled={disabled}
              style={({ pressed }) => [
                styles.card,
                pressed && styles.cardPressed,
                disabled && styles.cardDisabled,
              ]}
              onPress={() => pickReason(reason)}
            >
              <View style={styles.iconBox}>
                <Icon name={icon} size={22} color={colors.muc} />
              </View>
              <View style={styles.textWrap}>
                <Txt weight="bold" size={18} color={colors.muc}>
                  {LOOKUP_REASON_LABELS[reason]}
                </Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {LOOKUP_REASON_SUBTITLES[reason]}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    paddingBottom: 16,
  },
  card: {
    width: "48.5%",
    minHeight: 88,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  cardPressed: { backgroundColor: colors.khoiNen },
  cardDisabled: { opacity: 0.45 },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
  },
  textWrap: { flex: 1, gap: 2 },
});
