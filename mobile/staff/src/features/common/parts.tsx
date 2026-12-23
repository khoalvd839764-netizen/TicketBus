import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt, type IconName } from "@ticketbus/ui-mobile";

export function Loading() {
  return <ActivityIndicator size="large" color={colors.xanhXeBuyt} />;
}

/** Dòng "nhãn — giá trị" có đường kẻ dưới. */
export function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Txt size={15} color={colors.chuPhu}>
        {label}
      </Txt>
      <Txt weight="semibold" size={15} color={colors.muc} align="right" style={{ flex: 1 }}>
        {value}
      </Txt>
    </View>
  );
}

/** Dòng trong danh sách, có đường kẻ dưới. */
export function ListRow({ onPress, children }: { onPress?: () => void; children: React.ReactNode }) {
  return (
    <Pressable style={styles.listRow} onPress={onPress} disabled={!onPress}>
      {children}
    </Pressable>
  );
}

/** Khối ghi chú nền nhạt ("Chưa được duyệt thì…"). */
export function Note({ icon = "warn", text }: { icon?: IconName; text: string }) {
  return (
    <View style={styles.note}>
      <Icon name={icon} size={18} color={colors.xanhXeBuyt} />
      <Txt size={14} color={colors.muc} style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );
}

/** Nút mũi tên chuyển tuần, tháng. */
export function Pager({ label, onPrev, onNext }: { label: string; onPrev: () => void; onNext: () => void }) {
  return (
    <View style={styles.pager}>
      <Pressable hitSlop={8} style={styles.pagerButton} onPress={onPrev} accessibilityRole="button" accessibilityLabel="Trước">
        <Icon name="back" size={20} color={colors.xanhXeBuyt} />
      </Pressable>
      <Txt weight="semibold" size={15} color={colors.muc} align="center" style={{ flex: 1 }}>
        {label}
      </Txt>
      <Pressable hitSlop={8} style={styles.pagerButton} onPress={onNext} accessibilityRole="button" accessibilityLabel="Sau">
        <Icon name="chev" size={20} color={colors.xanhXeBuyt} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  infoRow: {
    flexDirection: "row",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  note: { flexDirection: "row", gap: 12, padding: 18, borderRadius: 20, backgroundColor: colors.khoiNen },
  pager: { flexDirection: "row", alignItems: "center", gap: 10 },
  pagerButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.khoiNen,
  },
});
