import React from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type RefreshControlProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { colors, radii } from "@ticketbus/tokens";
import { FROSTED, Icon, MessageView, Txt, useWaitedLong, Wiper, type IconName } from "@ticketbus/ui-mobile";
import type { Tone } from "../../lib/staffLogic";
import { CONTENT_WIDTH, useStaffTabInset } from "./StaffShell";

/** Từ chiều ngang này (máy tính bảng) thì chia hai cột, như Trang chủ App Hành khách. */
export const WIDE_WIDTH = 600;

/** Vùng cuộn chứa các thẻ rời. */
export function StaffScroll({
  children,
  refreshControl,
  contentStyle,
}: {
  children: React.ReactNode;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const bottomInset = useStaffTabInset();
  return (
    <ScrollView
      contentContainerStyle={[styles.scroll, { paddingBottom: bottomInset }, contentStyle]}
      refreshControl={refreshControl}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/** Một cột trên điện thoại, hai cột trên máy tính bảng. */
export function Columns({ left, right }: { left: React.ReactNode; right: React.ReactNode }) {
  const wide = useWindowDimensions().width >= WIDE_WIDTH;
  return (
    <View style={wide ? styles.columns : styles.stack}>
      <View style={wide ? styles.column : styles.stack}>{left}</View>
      <View style={wide ? styles.column : styles.stack}>{right}</View>
    </View>
  );
}

/** Thẻ kính mờ có tiêu đề và lối "Xem tất cả". */
export function Card({
  title,
  actionLabel,
  onAction,
  children,
}: {
  title?: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      {title ? (
        <View style={styles.cardHead}>
          <Txt weight="bold" size={16} color={colors.muc} style={{ flex: 1 }}>
            {title}
          </Txt>
          {actionLabel && onAction ? (
            <Pressable hitSlop={12} onPress={onAction} accessibilityRole="button">
              <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                {actionLabel}
              </Txt>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function Loading() {
  const long = useWaitedLong();
  return (
    <Card>
      <View style={styles.loading}>
        <Wiper />
        <Txt weight="semibold" size={15} color={colors.muc}>
          Đang tải…
        </Txt>
        {long ? (
          <Txt size={14} color={colors.chuPhu}>
            Mạng đang chậm, vẫn đang tải.
          </Txt>
        ) : null}
      </View>
    </Card>
  );
}

/** Trạng thái rỗng hoặc lỗi trong một thẻ. */
export function Message(props: Omit<React.ComponentProps<typeof MessageView>, "onDark">) {
  return (
    <Card>
      <MessageView {...props} />
    </Card>
  );
}

/** Ô ngày, cùng kiểu bảng số tuyến của App Hành khách. `off` là ngày không có ca. */
export function DateTile({ top, value, off = false }: { top: string; value: string; off?: boolean }) {
  return (
    <View style={[styles.dateTile, off && styles.dateTileOff]}>
      <Txt size={12} color={off ? colors.chuPhu : colors.trangNga} maxFontSizeMultiplier={1.2}>
        {top}
      </Txt>
      <Txt weight="number" size={22} color={off ? colors.chuPhu : colors.vangDong} maxFontSizeMultiplier={1.2}>
        {value}
      </Txt>
    </View>
  );
}

/** Hàng nút tròn dưới thẻ chính, như Trang chủ App Hành khách. */
export function Shortcuts({
  items,
  tone,
}: {
  items: Array<{ label: string; icon: IconName; onPress: () => void }>;
  tone: Tone;
}) {
  return (
    <View style={styles.shortcuts}>
      {items.map((item) => (
        <Pressable key={item.label} style={styles.shortcut} onPress={item.onPress} accessibilityRole="button">
          <View style={styles.shortcutIcon}>
            <Icon name={item.icon} size={26} color={colors.xanhXeBuyt} />
          </View>
          <Txt
            weight="medium"
            size={13}
            color={tone === "dark" ? colors.trangNga : colors.muc}
            align="center"
            maxFontSizeMultiplier={1.3}
          >
            {item.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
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

/** Dòng trong thẻ, có đường kẻ trên. `first` cho dòng đầu của thẻ không tiêu đề. */
export function ListRow({ onPress, first, children }: { onPress?: () => void; first?: boolean; children: React.ReactNode }) {
  return (
    <Pressable
      style={[styles.listRow, first && styles.listRowFirst]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
    >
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
  scroll: {
    flexGrow: 1,
    width: "100%",
    maxWidth: CONTENT_WIDTH,
    alignSelf: "center",
    paddingHorizontal: 14,
    paddingBottom: 24,
    gap: 12,
  },
  stack: { gap: 12 },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  column: { flex: 1, gap: 12 },
  card: { padding: 14, borderRadius: radii.button, backgroundColor: FROSTED, borderWidth: 1, borderColor: colors.trangNga },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 6 },
  loading: { alignItems: "center", gap: 10, paddingVertical: 24 },
  dateTile: {
    width: 54,
    minHeight: 54,
    paddingVertical: 4,
    borderRadius: radii.routeBadge,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
  },
  dateTileOff: { backgroundColor: colors.khoiNen },
  shortcuts: { flexDirection: "row", gap: 6 },
  shortcut: { flex: 1, alignItems: "center", gap: 6 },
  shortcutIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: FROSTED, alignItems: "center", justifyContent: "center" },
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
    minHeight: 64,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.duongKe,
  },
  listRowFirst: { borderTopWidth: 0 },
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
