import React, { useEffect, useState } from "react";
import { Alert as Dialog, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, QrCode, Txt } from "@ticketbus/ui-mobile";
import { BigCount } from "../features/common/BigCount";
import { Sheet, Shell, useBack, useLock } from "../features/common/ui";
import { errorCode, formatPosError, usePosApi } from "../lib/api";
import { formatDate, formatTime, formatVnd } from "../lib/format";
import { summaryRows } from "../lib/shiftLog";

/** F2 còn lượt chưa gửi, F3 xem trước khi kết ca, F4 phiếu kết ca. */
export default function CloseShiftRoute() {
  const router = useRouter();
  const { session, shift, log, queue, summary, closeShift, flush, signOut } = usePosApi();
  const [error, setError] = useState<string | null>(null);
  const [most, setMost] = useState(queue.pending);
  const [busy, run] = useLock();
  const waiting = !summary && queue.pending > 0;

  useBack(() => {
    if (!summary && !busy) router.back();
    return true;
  });

  useEffect(() => {
    if (queue.pending > most) setMost(queue.pending);
  }, [queue.pending]);

  useEffect(() => {
    if (!waiting) return;
    void flush();
    const t = setInterval(() => void flush(), 3000);
    return () => clearInterval(t);
  }, [waiting]);

  if (!session) return null;

  if (summary) {
    return (
      <Shell
        title="Đã kết ca"
        aside={
          <Txt weight="bold" size={17} color={colors.vangDong} style={styles.hand}>
            Mang {formatVnd(summary.cash_to_hand_in)} và phiếu đến Thu ngân cùng đơn vị.
          </Txt>
        }
        footer={<Button variant="accent" label="Đăng xuất" loading={busy} onPress={() => void run(signOut)} />}
      >
        <View style={styles.slip}>
          <Txt weight="bold" size={18} align="center">
            PHIẾU KẾT CA
          </Txt>
          <Txt size={13} align="center">
            Tuyến {summary.route.ref}, xe {summary.vehicle_plate}
            {"\n"}
            {formatDate(summary.opened_at)}, {formatTime(summary.opened_at)} đến {formatTime(summary.closed_at)}
          </Txt>
          <QrCode value={summary.slip_code} size={190} accessibilityLabel="Mã phiếu kết ca" />
          <Txt size={12} color={colors.chuPhu}>
            {summary.slip_code}
          </Txt>
          <Txt weight="bold" size={15} align="center">
            {summary.user_name}
            {summary.duty === "DRIVER" ? ", tài xế" : summary.duty === "ATTENDANT" ? ", tiếp viên" : ""}
          </Txt>
          <View style={styles.dash} />
          <Txt size={13} align="center">
            Thu ngân quét mã này để nhận
          </Txt>
        </View>
      </Shell>
    );
  }

  if (!shift) return <Redirect href="/" />;

  if (waiting) {
    return (
      <Shell
        title="Kết ca"
        onBack={() => router.back()}
        aside={<BigCount count={queue.pending} progress={most ? 1 - queue.pending / most : 0} />}
        footer={<Button label="Kết ca" disabled />}
      >
        <Txt color={colors.trangNga} align="center" style={styles.sending}>
          Đang gửi. Nếu mạng yếu, đưa máy lại gần Wi-Fi của bến.
        </Txt>
      </Shell>
    );
  }

  const full = log?.complete;
  const doClose = () =>
    run(async () => {
      setError(null);
      try {
        await closeShift();
      } catch (err) {
        setError(
          errorCode(err) === "SHIFT_EVENTS_PENDING"
            ? "Máy chủ còn thiếu lượt của máy này. Giữ máy có mạng rồi thử lại."
            : formatPosError(err),
        );
      }
    });
  const confirmClose = () =>
    Dialog.alert("Kết ca?", "Kết ca rồi không mở lại được.", [
      { text: "Hủy", style: "cancel" },
      { text: "Kết ca", style: "destructive", onPress: () => void doClose() },
    ]);

  return (
    <Shell
      title="Kết ca"
      onBack={() => router.back()}
      aside={
        <GlassPanel style={styles.cash}>
          <Txt size={15} color={colors.trangNga} align="center">
            Tiền mặt phải nộp
          </Txt>
          {full ? (
            <Txt weight="number" size={64} color={colors.vangDong} align="center" maxFontSizeMultiplier={1.1}>
              {formatVnd(log.cash)}
            </Txt>
          ) : (
            <Txt weight="semibold" color={colors.vangDong} align="center">
              Số chính thức hiện sau khi kết ca
            </Txt>
          )}
        </GlassPanel>
      }
      footerOnSheet
      footer={<Button label="Kết ca" loading={busy} onPress={confirmClose} />}
    >
      <Sheet style={styles.table}>
        {error ? <Alert tone="chan" title="Chưa kết được ca" message={error} /> : null}
        {full ? (
          summaryRows(log.counts, log.trips).map(([label, value]) => (
            <View key={label} style={styles.line}>
              <Txt size={15} color={colors.chuPhu} style={styles.flex}>
                {label}
              </Txt>
              <Txt weight="bold" size={17}>
                {value}
              </Txt>
            </View>
          ))
        ) : (
          <Txt color={colors.chuPhu} align="center">
            Máy không theo dõi đủ từ đầu ca nên chưa hiện số lượt. Số chính thức hiện sau khi kết ca.
          </Txt>
        )}
      </Sheet>
    </Shell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  hand: { paddingHorizontal: 22, paddingBottom: 18 },
  slip: { marginHorizontal: 30, backgroundColor: "#FFFFFF", alignItems: "center", gap: 8, padding: 20, marginBottom: 8 },
  dash: { alignSelf: "stretch", borderTopWidth: 1, borderStyle: "dashed", borderColor: colors.muc },
  sending: { paddingHorizontal: 34, paddingTop: 16 },
  cash: { marginHorizontal: 14, marginBottom: 14, paddingVertical: 18, paddingHorizontal: 16 },
  table: { gap: 0 },
  line: { flexDirection: "row", alignItems: "center", minHeight: 48, borderBottomWidth: 1.5, borderBottomColor: colors.duongKe },
});
