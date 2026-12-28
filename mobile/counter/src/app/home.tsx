import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterLookupReason } from "@ticketbus/api-client";
import { alerts, colors } from "@ticketbus/tokens";
import { Button, Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { TipRow } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { LOOKUP_REASON_LABELS, LOOKUP_REASON_SUBTITLES } from "../lib/counterLogic";

interface Choice {
  reason: CounterLookupReason;
  icon: IconName;
  label: string;
  sub: string;
  /** Làm thẻ mới đi thẳng vào phát hành (khách chưa chắc đã có tài khoản). */
  href: "/lookup" | "/issue-card";
}

const choice = (reason: CounterLookupReason, icon: IconName, href: Choice["href"] = "/lookup"): Choice => ({
  reason,
  icon,
  href,
  label: LOOKUP_REASON_LABELS[reason],
  sub: LOOKUP_REASON_SUBTITLES[reason],
});

const CHOICES: Choice[] = [
  choice("TOPUP", "money"),
  choice("CARD_ISSUE_REPLACE", "nfc", "/issue-card"),
  choice("REPORT_LOST", "lock"),
  { reason: "CARD_ISSUE_REPLACE", icon: "swap", href: "/lookup", label: "Đổi thẻ lỗi", sub: "Thẻ hỏng không do khách" },
  choice("CARD_RETURN", "redo"),
  choice("CONCESSION", "ticket"),
  choice("COMPLAINT", "warn"),
];

/** V4: chọn lý do phục vụ là bước đầu tiên. X3: mất mạng. */
export default function CounterHomeScreen() {
  const router = useRouter();
  const { shift, setSelectedReason, resetCustomerFlow, online, checkConnection } = useCounterApi();

  if (!shift) {
    return <Redirect href="/open-shift" />;
  }

  if (!online) {
    return (
      <CounterShell
        title="Đang mất mạng"
        hideOfflineBanner
        footer={
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Thử kết nối lại" onPress={() => void checkConnection()} />
          </View>
        }
      >
        <View style={styles.offline}>
          <Icon name="off" size={44} color={alerts.chan.fg} />
          <Txt weight="bold" size={24} color={alerts.chan.fg}>
            Tạm ngừng nạp tiền và làm thẻ
          </Txt>
          <Txt size={15} color={colors.muc}>
            Đừng nhận tiền của khách lúc này. App tự chạy lại khi có mạng.
          </Txt>
        </View>
        <Txt weight="bold" size={16} color={colors.muc}>
          Chỉ khách làm được ngay
        </Txt>
        <TipRow icon="phone" text="Nạp tiền trên app bằng mạng của điện thoại khách." />
        <TipRow icon="ticket" text="Mua vé lẻ bằng tiền mặt trên xe." />
      </CounterShell>
    );
  }

  const pick = (c: Choice) => {
    resetCustomerFlow();
    setSelectedReason(c.reason);
    if (c.href === "/issue-card") router.push("/issue-card");
    else router.push({ pathname: "/lookup", params: { replace: c.icon === "swap" ? "1" : "" } });
  };

  return (
    <CounterShell title="Khách cần gì?" subtitle="Chọn lý do trước, rồi mới tìm khách. Lý do được ghi nhật ký.">
      <ScrollView contentContainerStyle={styles.grid}>
        {CHOICES.map((c) => (
          <Pressable
            key={c.label}
            accessibilityRole="button"
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
            onPress={() => pick(c)}
          >
            <View style={styles.iconBox}>
              <Icon name={c.icon} size={22} color={colors.muc} />
            </View>
            <View style={styles.textWrap}>
              <Txt weight="bold" size={18} color={colors.muc}>
                {c.label}
              </Txt>
              <Txt size={13} color={colors.chuPhu}>
                {c.sub}
              </Txt>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingBottom: 12 },
  card: {
    width: "48.8%",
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
  iconBox: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.khoiNen, alignItems: "center", justifyContent: "center" },
  textWrap: { flex: 1, gap: 2 },
  offline: { gap: 8, padding: 26, borderRadius: 26, backgroundColor: alerts.chan.bg },
});
