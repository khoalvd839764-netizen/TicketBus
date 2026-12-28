import React, { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
  useWindowDimensions,
  type TextInputProps,
} from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, fontSizes, radii, space } from "@ticketbus/tokens";
import { Backdrop, GlassSurface, LogoIntro, Txt, fontFamily } from "@ticketbus/ui-mobile";
import { hasCounterIntroPlayed, markCounterIntroPlayed } from "../auth/introState";

export function CounterAuthShell({
  deviceLabel,
  children,
}: {
  deviceLabel: string;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [playIntro] = useState(() => !hasCounterIntroPlayed());

  useEffect(() => {
    if (playIntro) markCounterIntroPlayed();
  }, [playIntro]);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => {
      setKeyboardOpen(true);
      requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: true }));
    });
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Chừa đủ chỗ cho đôi cánh rộng 1,8 lần logo ở cột trái
  const maxLogoByLeft = Math.floor((width * 0.42 - 32) / 1.8);
  const logoSize = Math.max(120, Math.min(200, maxLogoByLeft));
  const wingBoxWidth = Math.ceil(logoSize * 1.8);

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior="padding"
      enabled={keyboardOpen}
      keyboardVerticalOffset={-insets.bottom}
    >
      <SystemBars style="light" />
      <Backdrop drum={false} />

      <View
        style={[
          styles.left,
          {
            paddingTop: Math.max(insets.top, 24),
            paddingBottom: Math.max(insets.bottom, 24),
            paddingLeft: Math.max(insets.left, 20),
          },
        ]}
      >
        <View style={[styles.logoSlot, { width: wingBoxWidth, height: logoSize }]}>
          <LogoIntro size={logoSize} play={playIntro} />
        </View>
        <Txt weight="bold" size={30} color={colors.trangNga} align="center">
          TicketBus Quầy
        </Txt>
        <Txt size={15} color={colors.trangNga} style={styles.deviceLabel} align="center">
          {deviceLabel}
        </Txt>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.right}
        contentContainerStyle={[
          styles.rightContent,
          {
            paddingTop: Math.max(insets.top, 24),
            paddingBottom: Math.max(insets.bottom, 24),
            paddingRight: Math.max(insets.right, 28),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <GlassSurface tone="light" radius={32} style={styles.card}>
          <View style={styles.cardInner}>{children}</View>
        </GlassSurface>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export interface CounterAuthInputProps extends TextInputProps {
  label: string;
  error?: string;
  passwordToggle?: boolean;
}

/** Ô nhập có forwardRef để Next nhảy sang ô kế tiếp và nút Hiện/Ẩn mật khẩu. */
export const CounterAuthInput = React.forwardRef<RNTextInput, CounterAuthInputProps>(
  function CounterAuthInput(
    { label, error, passwordToggle = false, secureTextEntry, style, onFocus, onBlur, ...rest },
    ref,
  ) {
    const [focused, setFocused] = useState(false);
    const [revealed, setRevealed] = useState(false);
    const borderColor = error ? colors.tuChoi : focused ? colors.xanhXeBuyt : colors.duongKe;
    const isSecure = passwordToggle ? !revealed : secureTextEntry;

    return (
      <View style={styles.inputWrap}>
        <Txt weight="medium" size={fontSizes.caption} color={colors.chuPhu}>
          {label}
        </Txt>
        <View
          style={[
            styles.inputBox,
            { borderColor, borderWidth: focused || error ? 2 : 1.5 },
          ]}
        >
          <RNTextInput
            ref={ref}
            accessibilityLabel={label}
            placeholderTextColor={colors.chuPhu}
            cursorColor={colors.xanhXeBuyt}
            selectionColor={colors.vangDong}
            secureTextEntry={isSecure}
            {...rest}
            onFocus={(e) => {
              setFocused(true);
              onFocus?.(e);
            }}
            onBlur={(e) => {
              setFocused(false);
              onBlur?.(e);
            }}
            style={[styles.inputField, style]}
          />
          {passwordToggle ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={revealed ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              hitSlop={6}
              onPress={() => setRevealed((v) => !v)}
              style={styles.toggleBtn}
            >
              <Txt weight="semibold" size={14} color={colors.xanhXeBuyt} maxFontSizeMultiplier={1.2}>
                {revealed ? "Ẩn" : "Hiện"}
              </Txt>
            </Pressable>
          ) : null}
        </View>
        {error ? (
          <Txt weight="medium" size={fontSizes.label} color={colors.tuChoi} accessibilityLiveRegion="polite">
            {error}
          </Txt>
        ) : null}
      </View>
    );
  },
);

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", backgroundColor: colors.xanhDongCo },
  left: {
    width: "42%",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    gap: 12,
  },
  logoSlot: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  deviceLabel: { opacity: 0.86 },
  right: {
    flex: 1,
  },
  rightContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 16,
  },
  card: {
    width: "100%",
    maxWidth: 520,
  },
  cardInner: {
    paddingHorizontal: 30,
    paddingVertical: 28,
    gap: 16,
  },
  inputWrap: { gap: space.xs + 2 },
  inputBox: {
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radii.input,
    backgroundColor: "#FFFFFF",
    paddingLeft: 16,
    paddingRight: 6,
  },
  inputField: {
    flex: 1,
    minHeight: 50,
    color: colors.muc,
    fontFamily: fontFamily.medium,
    fontSize: fontSizes.body,
    includeFontPadding: false,
  },
  toggleBtn: {
    minWidth: 52,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
});
