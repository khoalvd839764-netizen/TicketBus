import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, Icon, Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "../common/layout";

/** Hộp xác nhận kết thúc chuyến (F1) và sự cố xe (F5) trên nền màn quét. */
export function EndTripSheet({
  direction,
  count,
  breakdown,
  nextTrip,
  closingShift = false,
  busy,
  onEnd,
  onCancel,
}: {
  direction: string;
  count: number;
  breakdown?: { qrNfc: number; free: number; child: number; cash: number } | null;
  nextTrip: string | null;
  closingShift?: boolean;
  busy: boolean;
  onEnd: (incident: boolean) => void;
  onCancel: () => void;
}) {
  const [incident, setIncident] = useState(false);
  const insets = useSafeAreaInsets();
  const { tablet } = useLayout();
  const info = incident ? "Báo Quản lý để có xe thay" : closingShift ? null : nextTrip;
  const stats = breakdown
    ? [
        { label: "QR/Thẻ", value: breakdown.qrNfc },
        { label: "CCCD/thủ công", value: breakdown.free },
        { label: "Trẻ em/đi kèm", value: breakdown.child },
        { label: "Vé lẻ", value: breakdown.cash },
      ]
    : null;
  return (
    <View style={[StyleSheet.absoluteFill, tablet && styles.tabletOverlay]}>
      <Pressable style={styles.dim} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Đóng" />
      <View style={[styles.sheet, tablet && styles.sheetTablet]}>
        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: tablet ? 24 : insets.bottom + 16 }]}>
          <Txt weight="bold" size={24}>
            {incident
              ? "Xe gặp sự cố giữa chuyến?"
              : closingShift
                ? "Kết thúc chuyến để kết ca?"
                : `Kết thúc chuyến ${direction}?`}
          </Txt>
          <Txt color={colors.chuPhu}>
            {incident
              ? `Đã ghi ${count} lượt. Khách sang xe khác không phải trả tiền lại, và vẫn được hoàn chênh khi xuống.`
              : `Đã ghi ${count} lượt. Sau khi kết thúc, khách quẹt lại sẽ tính là lượt mới.`}
          </Txt>
          {stats ? (
            <View style={styles.statsGrid}>
              {stats.map((item) => (
                <View key={item.label} style={[styles.statCell, tablet && styles.statCellWide]}>
                  <Txt weight="number" size={28} color={colors.muc} maxFontSizeMultiplier={1.2}>
                    {item.value}
                  </Txt>
                  <Txt size={13} color={colors.chuPhu} align="center">
                    {item.label}
                  </Txt>
                </View>
              ))}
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
          <Button
            label={
              incident
                ? "Xác nhận sự cố, kết thúc chuyến"
                : closingShift
                  ? "Kết thúc chuyến, sang kết ca"
                  : "Kết thúc chuyến"
            }
            loading={busy}
            onPress={() => onEnd(incident)}
            style={styles.first}
          />
          <Button variant="soft" label={incident ? "Quay lại" : "Chạy tiếp"} onPress={incident ? () => setIncident(false) : onCancel} />
          {incident ? null : <Button variant="danger" label="Xe gặp sự cố" onPress={() => setIncident(true)} />}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tabletOverlay: { alignItems: "center", justifyContent: "center", padding: 24 },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(6,40,28,0.75)" },
  sheet: {
    marginTop: "auto",
    maxHeight: "90%",
    flexShrink: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
  },
  sheetTablet: {
    marginTop: 0,
    width: "100%",
    maxWidth: 560,
    borderRadius: 32,
  },
  body: { paddingHorizontal: 22, paddingTop: 24, gap: 12 },
  statsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statCell: {
    width: "48.5%",
    flexGrow: 1,
    backgroundColor: colors.khoiNen,
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  statCellWide: { width: "22%" },
  info: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: colors.khoiNen, borderRadius: 16, padding: 16 },
  flex: { flex: 1 },
  first: { marginTop: 10 },
});
