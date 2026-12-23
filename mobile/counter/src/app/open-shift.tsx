import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NumPad } from "../features/common/NumPad";
import { useCounterApi } from "../lib/counterApi";
import { appendKeypad, formatCounterError, formatVnd, parseVndInput } from "../lib/counterLogic";

/** U1: Mở ca quầy, nhập tiền mặt đầu ca. */
export default function OpenShiftScreen() {
  const router = useRouter();
  const { api, online, session, device, shift, setShift } = useCounterApi();
  const [cashRaw, setCashRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (shift) {
    return <Redirect href="/home" />;
  }

  const openingCash = parseVndInput(cashRaw);

  const handleOpen = async () => {
    if (busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const opened = await api.openCounterShift({ opening_cash: openingCash, device_time: Date.now() });
      setShift(opened);
      router.replace("/home");
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title="Mở ca"
      subtitle="Nhập tiền mặt đầu ca (tiền lẻ để thối cho khách)"
      footer={
        <Button
          label={openingCash > 0 ? `Mở ca với ${formatVnd(openingCash)}` : "Mở ca"}
          loading={busy}
          disabled={!online || busy}
          onPress={() => void handleOpen()}
        />
      }
    >
      {error ? <Alert tone="chan" title="Không mở được ca" message={error} /> : null}
      <View style={styles.columns}>
        <View style={styles.leftCol}>
          <GlassPanel style={styles.heroCard}>
            <Txt size={15} color={colors.trangNga} style={{ opacity: 0.85 }}>
              Tiền mặt đầu ca
            </Txt>
            <Txt weight="number" size={44} color={colors.vangDong}>
              {formatVnd(openingCash)}
            </Txt>
            <Txt size={14} color={colors.trangNga} style={{ opacity: 0.8 }}>
              Tiền lẻ để thối cho khách
            </Txt>
          </GlassPanel>

          <View style={styles.profileCard}>
            <View style={styles.shieldBox}>
              <Icon name="shield" size={22} color={colors.vangDong} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="bold" size={16} color={colors.muc}>
                {session?.full_name || session?.username || "Thu ngân"}
              </Txt>
              <Txt weight="semibold" size={13} color={colors.xanhDongCo}>
                Thu ngân
              </Txt>
              <Txt size={12} color={colors.chuPhu}>
                {device?.name ? `Máy ${device.name}` : "Máy quầy"}
              </Txt>
            </View>
          </View>
        </View>

        <View style={styles.rightCol}>
          <NumPad
            disabled={busy}
            onKey={(k) => {
              setCashRaw((cur) => appendKeypad(cur, k, 9));
              setError(null);
            }}
          />
        </View>
      </View>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: "row", gap: 24, alignItems: "center" },
  leftCol: { flex: 1.2, gap: 16 },
  rightCol: { flex: 1 },
  heroCard: { minHeight: 230, justifyContent: "center", gap: 10, paddingHorizontal: 28 },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  shieldBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
  },
});
