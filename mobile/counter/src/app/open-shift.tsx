import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, SessionCard, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NumPad } from "../features/common/NumPad";
import { useCounterApi } from "../lib/counterApi";
import {
  appendKeypad,
  formatCounterError,
  formatDeviceName,
  formatTimeVn,
  formatVnd,
  parseVndInput,
} from "../lib/counterLogic";

/** U1: mở ca quầy, nhập tiền mặt đầu ca. */
export default function OpenShiftScreen() {
  const router = useRouter();
  const { api, online, session, device, shift, assignment, setShift, refreshShift } = useCounterApi();
  const [cashRaw, setCashRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshShift();
    }, [refreshShift]),
  );

  if (shift) return <Redirect href="/home" />;

  const openingCash = parseVndInput(cashRaw);

  const open = async () => {
    if (busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const opened = await api.openCounterShift({ opening_cash: openingCash, device_time: Date.now() });
      setShift(opened);
      void refreshShift();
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
      subtitle={
        assignment
          ? `Ca của bạn hôm nay: ${assignment.counter_location ?? "quầy"}, ${formatTimeVn(assignment.start_at)} đến ${formatTimeVn(assignment.end_at)}`
          : "Nhập tiền mặt đầu ca"
      }
    >
      {error ? <Alert tone="chan" title="Không mở được ca" message={error} /> : null}
      <View style={styles.columns}>
        <View style={styles.left}>
          <GlassPanel style={styles.hero}>
            <Txt size={15} color={colors.trangNga}>
              Tiền mặt đầu ca
            </Txt>
            <Txt
              weight="number"
              size={52}
              color={colors.vangDong}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatVnd(openingCash)}
            </Txt>
            <Txt size={14} color={colors.trangNga}>
              Tiền lẻ để thối cho khách
            </Txt>
          </GlassPanel>
          <SessionCard
            userName={session?.full_name || session?.username || "Thu ngân"}
            unitLine={device?.company_name ? `Thu ngân, ${device.company_name}` : "Thu ngân"}
            deviceName={[formatDeviceName(device?.name), assignment?.counter_location]
              .filter(Boolean)
              .join(", ")}
          />
        </View>
        <View style={styles.right}>
          <NumPad
            expand
            disabled={busy}
            onPreset={(v) => {
              setCashRaw(v);
              setError(null);
            }}
            onKey={(k) => {
              setCashRaw((cur) => appendKeypad(cur, k, 9));
              setError(null);
            }}
          />
          <Button
            label={openingCash > 0 ? `Mở ca với ${formatVnd(openingCash)}` : "Mở ca"}
            loading={busy}
            disabled={!online || busy}
            onPress={() => void open()}
          />
        </View>
      </View>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: "row", alignItems: "stretch", gap: 22 },
  left: { flex: 1.05, gap: 16, justifyContent: "space-between" },
  right: { flex: 1, gap: 14, justifyContent: "space-between" },
  hero: { flex: 1, minHeight: 220, justifyContent: "center", gap: 14, paddingHorizontal: 28 },
});
