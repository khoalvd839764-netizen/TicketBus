import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterCloseShiftResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatDateTimeVn, formatVnd } from "../lib/counterLogic";

/** U4: Kết ca — phiếu bàn giao KHÔNG in số tiền phải nộp và KHÔNG có số vé lẻ. */
export default function CloseShiftScreen() {
  const router = useRouter();
  const { api, online, shift, setShift, signOut } = useCounterApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<CounterCloseShiftResponse | null>(null);

  if (!shift && !receipt) {
    return <Redirect href="/open-shift" />;
  }

  const handleClose = async () => {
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
          <Button
            label="Đăng xuất"
            onPress={async () => {
              await signOut();
              router.replace("/");
            }}
          />
        }
      >
        <GlassPanel style={styles.hero}>
          <Txt weight="bold" size={28} color={colors.vangDong}>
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

  return (
    <CounterShell
      title="Kết ca"
      subtitle={`Mã phiếu ${shift?.slip_code ?? ""} · Mở lúc ${formatDateTimeVn(shift?.opened_at)}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button
              variant="outline"
              label="Đăng xuất"
              disabled={busy}
              onPress={async () => {
                await signOut();
                router.replace("/");
              }}
            />
          </View>
          <View style={{ flex: 1.6 }}>
            <Button
              label="Kết ca và in phiếu"
              loading={busy}
              disabled={!online || busy}
              onPress={() => void handleClose()}
            />
          </View>
        </>
      }
    >
      {error ? <Alert tone="chan" title="Không kết được ca" message={error} /> : null}
      <GlassPanel style={styles.hero}>
        <Txt size={14} color={colors.trangNga} style={{ opacity: 0.85 }}>
          Tiền mặt trong ca hiện tại
        </Txt>
        <Txt weight="number" size={44} color={colors.vangDong}>
          {formatVnd(shift?.cash_collected ?? 0)}
        </Txt>
        <Txt size={14} color={colors.trangNga} style={{ opacity: 0.8 }}>
          Tiền đầu ca: {formatVnd(shift?.opening_cash ?? 0)}
        </Txt>
      </GlassPanel>
      <Alert title="Phiếu bàn giao sau khi kết ca không in số tiền phải nộp và số vé lẻ." />
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  hero: { padding: 28, gap: 10 },
});
