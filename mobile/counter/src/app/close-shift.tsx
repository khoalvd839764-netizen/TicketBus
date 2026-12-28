import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import type { CounterCloseShiftResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { Row } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatDateTimeVn, formatDeviceName, formatTimeVn, formatVnd } from "../lib/counterLogic";

/** U4: kết ca. Phiếu bàn giao không có số tiền phải nộp và số vé lẻ. */
export default function CloseShiftScreen() {
  const router = useRouter();
  const { api, online, shift, setShift, refreshShift, signOut, device } = useCounterApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<CounterCloseShiftResponse | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshShift();
    }, [refreshShift]),
  );

  if (!shift && !receipt) return <Redirect href="/open-shift" />;

  const logout = async () => {
    if (await signOut()) router.replace("/");
    else setError("Còn giao dịch chưa rõ kết quả, chưa đăng xuất được.");
  };

  const close = async () => {
    if (!shift || busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.closeCounterShift(shift.id, {});
      setReceipt(res);
      setShift(null);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  if (receipt) {
    return (
      <CounterShell
        title="Đã kết ca"
        subtitle={`Phiếu bàn giao ${receipt.slip_code}`}
        footer={
          <View style={{ flex: 1 }}>
            <Button label="Đăng xuất" onPress={() => void logout()} />
          </View>
        }
      >
        <GlassPanel style={styles.hero}>
          <Txt weight="number" size={32} color={colors.vangDong}>
            Phiếu {receipt.slip_code}
          </Txt>
          <Txt size={15} color={colors.trangNga}>
            Mở ca: {formatDateTimeVn(receipt.opened_at)}
          </Txt>
          <Txt size={15} color={colors.trangNga}>
            Kết ca: {formatDateTimeVn(receipt.closed_at)}
          </Txt>
        </GlassPanel>
        <Alert title={receipt.receipt_note} />
      </CounterShell>
    );
  }

  const b = shift?.breakdown;
  return (
    <CounterShell
      title="Kết ca"
      subtitle={`${shift?.counter_location ?? formatDeviceName(device?.name, "Quầy")}, mở lúc ${formatTimeVn(shift?.opened_at)}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Đăng xuất" disabled={busy} onPress={() => void logout()} />
          </View>
          <View style={{ flex: 3 }}>
            <Button label="Kết ca và in phiếu" loading={busy} disabled={!online || busy} onPress={() => void close()} />
          </View>
        </>
      }
    >
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        {error ? <Alert tone="chan" title="Không thực hiện được" message={error} /> : null}
        <GlassPanel drum style={styles.hero}>
          <Txt size={14} color={colors.trangNga}>
            Tiền mặt phải bàn giao
          </Txt>
          <Txt weight="number" size={48} color={colors.vangDong}>
            {formatVnd(shift?.cash_collected ?? 0)}
          </Txt>
        </GlassPanel>
        <Row label="(+) Tiền đầu ca" value={`+${formatVnd(shift?.opening_cash ?? 0)}`} />
        {b ? (
          <>
            <Row label="(+) Khách nạp tiền" value={`+${formatVnd(b.cash_topup)}`} />
            <Row label="(+) Cọc thẻ thu" value={`+${formatVnd(b.card_deposit)}`} />
            <Row label="(-) Cọc và số dư trả khách" value={`-${formatVnd(b.refunds)}`} />
            <Row label={`(+) Nhận bàn giao, ${b.handover_count} ca`} value={`+${formatVnd(b.handover_received)}`} />
          </>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  hero: { padding: 24, gap: 6 },
});
