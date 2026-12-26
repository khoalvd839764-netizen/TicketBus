import React, { useEffect, useState } from "react";
import { Keyboard, Pressable, ScrollView, StyleSheet, ToastAndroid, View, type StyleProp, type ViewStyle } from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { alerts, badges, colors, radii, space } from "@ticketbus/tokens";
import { Backdrop, BottomBar, FROSTED, Icon, MessageView, Txt, useWaitedLong, Wiper, type BottomBarItem, type IconName } from "@ticketbus/ui-mobile";

export const comingSoon = () => ToastAndroid.show("Chức năng này sẽ có ở bản sau", ToastAndroid.SHORT);

const TABS: BottomBarItem[] = [
  { key: "home", label: "Trang chủ", icon: "home" },
  { key: "routes", label: "Tuyến", icon: "pin" },
  { key: "qr", label: "Mã QR", icon: "qr", raised: true },
  { key: "history", label: "Lịch sử", icon: "clock" },
  { key: "account", label: "Tài khoản", icon: "user" },
];

const TAB_PATHS = { routes: "/routes", qr: "/qr", history: "/trips", account: "/account" } as const;

/** Thanh dưới. Trang chủ luôn nằm đáy, nên nút Back từ tab nào cũng về Trang chủ. */
export function TabBar({ active }: { active: "home" | "routes" | "history" | "account" }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const select = (key: string) => {
    if (key === active) return;
    if (key === "home") {
      if (router.canDismiss()) router.dismissAll();
      else router.replace("/home");
      return;
    }
    const path = TAB_PATHS[key as keyof typeof TAB_PATHS];
    if (active === "home" || key === "qr") router.push(path);
    else router.replace(path);
  };
  return (
    <View style={styles.tabBar}>
      <BottomBar items={TABS} activeKey={active} onSelect={select} bottomInset={insets.bottom} />
    </View>
  );
}

// Nền kính mờ và trạng thái rỗng dùng chung với App Nhân viên
export { Backdrop, FROSTED, MessageView };

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: { label: string; onPress: () => void } }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.back}>
          <Icon name="back" size={22} color={colors.trangNga} />
        </Pressable>
      ) : null}
      <Txt weight="bold" size={22} color={colors.trangNga} style={[styles.title, !onBack && styles.titleAlone]}>
        {title}
      </Txt>
      {right ? (
        <Pressable onPress={right.onPress} accessibilityRole="button" style={styles.right}>
          <Txt weight="semibold" size={16} color={colors.trangNga}>
            {right.label}
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Chiều cao bàn phím đang mở; bàn phím mở sẵn từ màn trước cũng tính. */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    setHeight(Keyboard.metrics()?.height ?? 0);
    const shown = Keyboard.addListener("keyboardDidShow", (e) => setHeight(e.endCoordinates.height));
    const hidden = Keyboard.addListener("keyboardDidHide", () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

/**
 * Màn nền xanh, phần dưới là tấm trắng bo góc. `top` nằm trên nền xanh.
 * Cả màn cuộn được, `footer` bị đẩy xuống đáy khi còn chỗ.
 */
export function SheetScreen({
  header,
  top,
  children,
  footer,
  scrollRef,
}: {
  scrollRef?: React.Ref<ScrollView>;
  header: React.ReactNode;
  top?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  return (
    // Android tràn viền không tự co màn khi bàn phím mở, nên tự chừa chỗ
    <View style={[styles.screen, { paddingBottom: keyboard }]}>
      <Backdrop />
      <SystemBars style={{ statusBar: "light", navigationBar: "dark" }} />
      {header}
      <ScrollView ref={scrollRef} contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled" bounces={false}>
        {top}
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
          {children}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </ScrollView>
    </View>
  );
}

/** Dải cảnh báo trên nền xanh (J1–J4). */
export function Banner({
  tone,
  title,
  message,
  onPress,
}: {
  tone: "nhac" | "chan" | "dark";
  title: string;
  message?: string;
  onPress?: () => void;
}) {
  const look = {
    nhac: { bg: badges.cho.bg, mark: badges.cho.fg, title: colors.muc, body: colors.muc },
    chan: { bg: badges.xau.bg, mark: badges.xau.fg, title: alerts.chan.fg, body: colors.muc },
    dark: { bg: colors.xanhDongCo, mark: colors.vangDong, title: colors.trangNga, body: colors.trangNga },
  }[tone];
  return (
    <Pressable
      style={[styles.banner, { backgroundColor: look.bg }]}
      disabled={!onPress}
      onPress={onPress}
      accessibilityRole={onPress ? "button" : "alert"}
    >
      <View style={styles.mark}>
        {tone === "dark" ? (
          <Icon name="off" size={22} color={look.mark} />
        ) : (
          <Txt weight="bold" size={20} color={look.mark}>
            !
          </Txt>
        )}
      </View>
      <View style={styles.flex}>
        <Txt weight="bold" color={look.title}>
          {title}
        </Txt>
        {message ? (
          <Txt size={14} color={look.body}>
            {message}
          </Txt>
        ) : null}
      </View>
      {onPress ? <Icon name="chev" size={18} color={look.body} /> : null}
    </Pressable>
  );
}

/** Dòng "nhãn — giá trị" có kẻ dưới (K2, L2). */
export function InfoRow({ label, value, color = colors.muc }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.info}>
      <Txt size={15} color={colors.chuPhu} style={styles.infoLabel}>
        {label}
      </Txt>
      <Txt weight="semibold" size={15} color={color} align="right" style={styles.infoValue}>
        {value}
      </Txt>
    </View>
  );
}

/** Dòng danh sách có biểu tượng (K4, N1). */
export function IconBox({ name }: { name: IconName }) {
  return (
    <View style={styles.iconBox}>
      <Icon name={name} size={22} color={colors.xanhXeBuyt} />
    </View>
  );
}

/** Chờ trong màn. Quá 5 giây thì hiện `slowMessage` để khách biết app không treo; null = không hiện. */
export function LoadingView({
  message = "Đang tải…",
  slowMessage = "Mạng đang chậm, vẫn đang tải.",
  onDark,
  style,
}: {
  message?: string;
  slowMessage?: string | null;
  onDark?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const long = useWaitedLong();
  const color = onDark ? colors.trangNga : colors.chuPhu;
  return (
    <View style={[styles.center, style]}>
      <Wiper />
      <Txt weight="semibold" size={15} color={onDark ? colors.trangNga : colors.muc} align="center">
        {message}
      </Txt>
      {long && slowMessage ? (
        <Txt size={14} color={color} align="center">
          {slowMessage}
        </Txt>
      ) : null}
    </View>
  );
}

export function ErrorView({ message, isOffline, onRetry, onDark }: { message: string; isOffline?: boolean; onRetry: () => void; onDark?: boolean }) {
  return (
    <MessageView
      icon={isOffline ? "off" : "warn"}
      title={isOffline ? "Điện thoại đang mất mạng" : "Chưa tải được dữ liệu"}
      message={message}
      actionLabel="Thử lại"
      onAction={onRetry}
      onDark={onDark}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  tabBar: { position: "absolute", left: 0, right: 0, bottom: 0 },
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingBottom: 12, minHeight: 64 },
  back: { width: 40, height: 44, alignItems: "center", justifyContent: "center" },
  title: { flex: 1 },
  titleAlone: { marginLeft: 8 },
  right: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  sheet: {
    flexGrow: 1,
    backgroundColor: FROSTED,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    paddingHorizontal: 22,
    paddingTop: 24,
  },
  footer: { flexGrow: 1, justifyContent: "flex-end", gap: space.md, paddingTop: space.xxl },
  banner: { flexDirection: "row", borderRadius: 22, paddingVertical: 14, paddingLeft: 16, paddingRight: 18, gap: 8 },
  mark: { width: 28, alignItems: "center" },
  info: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: space.md,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  infoLabel: { flexShrink: 1 },
  infoValue: { flexGrow: 1 },
  iconBox: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.khoiNen, alignItems: "center", justifyContent: "center" },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  segments: { flexDirection: "row", gap: 4, padding: 3, borderRadius: radii.button, backgroundColor: colors.khoiNen },
  segment: { flex: 1, minHeight: 40, borderRadius: radii.input, alignItems: "center", justifyContent: "center" },
  segmentOn: { backgroundColor: colors.xanhDongCo },
  center: { alignItems: "center", justifyContent: "center", paddingVertical: 40, paddingHorizontal: space.lg, gap: space.md },
});

/** Dòng bấm được: biểu tượng, hai dòng chữ, phần cuối tùy chọn (N6, N7). */
export function ListRow({
  icon,
  title,
  note,
  right,
  onPress,
}: {
  icon: IconName;
  title: string;
  note?: string;
  right?: React.ReactNode;
  onPress?: () => void;
}) {
  return (
    <Pressable style={styles.listRow} onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? "button" : undefined}>
      <IconBox name={icon} />
      <View style={styles.flex}>
        <Txt weight="semibold" size={15}>
          {title}
        </Txt>
        {note ? (
          <Txt size={13} color={colors.chuPhu}>
            {note}
          </Txt>
        ) : null}
      </View>
      {right}
    </Pressable>
  );
}

/** Thanh chọn một trong vài mục (K3, M2). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View style={styles.segments}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          style={[styles.segment, o.value === value && styles.segmentOn]}
          onPress={() => onChange(o.value)}
          accessibilityRole="tab"
          accessibilityState={{ selected: o.value === value }}
        >
          <Txt weight="semibold" size={15} color={o.value === value ? colors.vangDong : colors.chuPhu}>
            {o.label}
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}
