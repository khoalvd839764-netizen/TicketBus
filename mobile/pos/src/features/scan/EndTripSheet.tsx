import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, Icon, Txt } from "@ticketbus/ui-mobile";

/** Hộp xác nhận kết thúc chuyến (F1) và sự cố xe (F5) trên nền màn quét. */
export function EndTripSheet({
  direction,
  count,
  breakdown,
  nextTrip,
  busy,
  onEnd,
  onCancel,
}: {
  direction: string;
  count: number;
  breakdown?: { qrNfc: number; free: number; child: number; cash: number } | null;
  nextTrip: string | null;
  busy: boolean;
  onEnd: (incident: boolean) => void;
  onCancel: () => void;
}) {
  const [incident, setIncident] = useState(false);
  const insets = useSafeAreaInsets();
  const info = incident ? "Báo Quản lý để có xe thay" : nextTrip;
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable style={styles.dim} onPress={onCancel} accessibilityLabel="Đóng" />
      <View style={styles.sheet}>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + 16 }]}>
          <Txt weight="bold" size={24}>
            {incident ? "Xe gặp sự cố giữa chuyến?" : `Kết thúc chuyến ${direction}?`}
          </Txt>
          <Txt color={colors.chuPhu}>
            {incident
              ? `Đã ghi ${count} lượt. Khách sang xe khác không phải trả tiền lại, và vẫn được hoàn chênh khi xuống.`
              : `Đã ghi ${count} lượt. Sau khi kết thúc, khách quẹt lại sẽ tính là lượt mới.`}
          </Txt>
          {breakdown ? (
            <View style={styles.info}>
              <Txt size={14} color={colors.muc} style={styles.flex}>
                QR/Thẻ: {breakdown.qrNfc} · CCCD/thủ công: {breakdown.free} · Trẻ em/đi kèm: {breakdown.child} · Vé lẻ tiền mặt:{" "}
                {breakdown.cash}
              </Txt>
            </View>
          ) : null}
          {info ? (
            <View style={styles.info}>
              <Icon name="clock" size={20} color={colors.xanhXeBuyt} />
              <Txt weight="semibold" style={styles.flex}>
                {info}
              </Txt>
            </View>
          ) : null}
          <Button label={incident ? "Xác nhận sự cố, kết thúc chuyến" : "Kết thúc chuyến"} loading={busy} onPress={() => onEnd(incident)} style={styles.first} />
          <Button variant="soft" label={incident ? "Quay lại" : "Chạy tiếp"} onPress={incident ? () => setIncident(false) : onCancel} />
          {incident ? null : <Button variant="danger" label="Xe gặp sự cố" onPress={() => setIncident(true)} />}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { flex: 1, minHeight: 60, backgroundColor: "rgba(6,40,28,0.75)" },
  sheet: { flexShrink: 1, backgroundColor: colors.trangNga, borderTopLeftRadius: 32, borderTopRightRadius: 32, marginTop: -32 },
  body: { paddingHorizontal: 22, paddingTop: 24, gap: 12 },
  info: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.khoiNen, borderRadius: 16, padding: 16 },
  flex: { flex: 1 },
  first: { marginTop: 10 },
});
