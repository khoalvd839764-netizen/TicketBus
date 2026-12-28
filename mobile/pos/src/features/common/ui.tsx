import React, { useCallback, useRef, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useFocusEffect, type Router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { colors } from "@ticketbus/tokens";
import { GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "./layout";

const WideAsideCtx = React.createContext(false);

/** Chống bấm hai lần: ref chặn ngay, state chỉ để hiện đang chạy. */
export function useLock(): [boolean, (job: () => Promise<unknown>) => Promise<void>] {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (job: () => Promise<unknown>) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await job();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }, []);
  return [busy, run];
}

/** Nút quay lại của Android khi màn đang được xem. Trả true là đã xử lý. */
export function useBack(handler: () => boolean) {
  const ref = useRef(handler);
  ref.current = handler;
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => ref.current());
      return () => sub.remove();
    }, []),
  );
}

export type RootPath = "/" | "/device" | "/shift" | "/trip-start" | "/scan" | "/close-shift";

/** Đổi sang màn gốc mới, không để lùi lại màn cũ. */
export function goRoot(router: Router, path: RootPath) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(path);
}

export function Background() {
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
      <Defs>
        <LinearGradient id="nen" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.4" stopColor={colors.xanhXeBuyt} />
          <Stop offset="1" stopColor="#063A27" />
        </LinearGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#nen)" />
    </Svg>
  );
}

export function Header({ title, onBack, right }: { title: string; onBack?: () => void; right?: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, { paddingTop: Math.max(insets.top, 16) + 4, paddingLeft: onBack ? 8 : 22 }]}>
      {onBack ? (
        <Pressable onPress={onBack} hitSlop={8} style={styles.back} accessibilityRole="button" accessibilityLabel="Quay lại">
          <Icon name="back" size={24} color={colors.trangNga} />
        </Pressable>
      ) : null}
      <Txt weight="bold" size={22} color={colors.trangNga} style={styles.flex}>
        {title}
      </Txt>
      {right}
    </View>
  );
}

export function TextLink({ label, onPress, color = colors.trangNga }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityRole="button" style={styles.link}>
      <Txt weight="semibold" size={16} color={color}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Màn nền xanh: tiêu đề, phần cuộn được, nút chính ghim ở đáy. */
export function Shell({
  title,
  onBack,
  right,
  aside,
  footer,
  footerOnSheet,
  children,
}: {
  title?: string;
  onBack?: () => void;
  right?: React.ReactNode;
  /** Khối nhấn (GlassPanel, DrumMessage, BigCount...): điện thoại đặt trên children, wide đặt cột trái (~42%). */
  aside?: React.ReactNode;
  footer?: React.ReactNode;
  /** Chân trang nằm trên nền trắng, liền với Sheet. */
  footerOnSheet?: boolean;
  children?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { tablet, wide } = useLayout();
  const twoCol = wide && !!aside;
  const centeredTablet = tablet && !twoCol;

  const header = title ? <Header title={title} onBack={onBack} right={right} /> : <View style={{ height: insets.top }} />;

  if (twoCol) {
    return (
      <WideAsideCtx.Provider value={true}>
        <KeyboardAvoidingView style={styles.screen} behavior="padding">
          <Background />
          {header}
          <View style={styles.wideBody}>
            <View style={[styles.wideAside, { paddingBottom: insets.bottom + 16 }]}>{aside}</View>
            <View style={styles.wideMain}>
              <ScrollView style={styles.flex} contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled">
                {children}
              </ScrollView>
              {footer ? (
                <View
                  style={[
                    styles.footer,
                    footerOnSheet && styles.footerSheet,
                    styles.wideFooter,
                    { paddingBottom: insets.bottom + 16, paddingRight: Math.max(insets.right, 22) },
                  ]}
                >
                  {footer}
                </View>
              ) : null}
            </View>
          </View>
        </KeyboardAvoidingView>
      </WideAsideCtx.Provider>
    );
  }

  return (
    <WideAsideCtx.Provider value={false}>
      <KeyboardAvoidingView style={styles.screen} behavior="padding">
        <Background />
        {header}
        <ScrollView style={styles.flex} contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled">
          <View style={[styles.grow, centeredTablet && styles.tabletCol]}>
            {aside}
            {children}
          </View>
        </ScrollView>
        {footer ? (
          <View style={[styles.footerWrap, footerOnSheet && styles.footerSheetBg]}>
            <View
              style={[
                styles.footer,
                footerOnSheet && styles.footerSheet,
                centeredTablet && styles.tabletCol,
                { paddingBottom: insets.bottom + 16 },
              ]}
            >
              {footer}
            </View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </WideAsideCtx.Provider>
  );
}

/** Tấm trắng bo góc trên, chiếm hết phần còn lại. */
export function Sheet({ children, style }: { children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const inWideAside = React.useContext(WideAsideCtx);
  return <View style={[styles.sheet, inWideAside && styles.sheetWideRight, style]}>{children}</View>;
}

/** Mặt kính trống đồng với lời báo lớn (A4–A7). */
export function DrumMessage({ code, title, message }: { code?: string; title: string; message: string }) {
  return (
    <GlassPanel drum style={styles.drum}>
      {code ? (
        <Txt weight="number" size={48} color={colors.vangDong} maxFontSizeMultiplier={1.2} style={styles.code}>
          {code}
        </Txt>
      ) : null}
      <Txt weight="bold" size={24} color={colors.trangNga}>
        {title}
      </Txt>
      <Txt color={colors.trangNga} leading={1.6}>
        {message}
      </Txt>
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  flex: { flex: 1 },
  grow: { flexGrow: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 22, paddingBottom: 12 },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  link: { minHeight: 44, justifyContent: "center" },
  wideBody: { flex: 1, flexDirection: "row" },
  wideAside: { width: "42%", justifyContent: "center" },
  wideMain: { flex: 1 },
  wideFooter: { alignItems: "stretch" },
  tabletCol: { width: "100%", maxWidth: 720, alignSelf: "center" },
  footerWrap: { width: "100%" },
  footerSheetBg: { backgroundColor: colors.trangNga },
  footer: { paddingHorizontal: 14, paddingTop: 12, gap: 14 },
  footerSheet: { backgroundColor: colors.trangNga, paddingHorizontal: 22 },
  sheet: {
    flexGrow: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 8,
    gap: 12,
  },
  sheetWideRight: { borderTopRightRadius: 0 },
  drum: { marginHorizontal: 14, minHeight: 440, justifyContent: "flex-end", gap: 12, paddingHorizontal: 30, paddingVertical: 36 },
  code: { letterSpacing: 1 },
});
