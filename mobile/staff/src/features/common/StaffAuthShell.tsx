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
import { Backdrop, GlassSurface, Icon, Logo, LogoIntro, Txt, fontFamily } from "@ticketbus/ui-mobile";
import { hasStaffIntroPlayed, markStaffIntroPlayed } from "../auth/introState";

export interface StaffAuthShellProps {
  /** true cho màn đăng nhập (chạy LogoIntro một lần mỗi lần mở app); false dùng logo tĩnh. */
  animatedLogo?: boolean;
  /** Hiện nút quay lại ở góc trên trái (dùng cho màn Đổi mật khẩu). */
  showBack?: boolean;
  onBack?: () => void;
  subtitle?: string;
  children: React.ReactNode;
}

/** Khung dùng chung cho đăng nhập, xác nhận đơn vị và đổi mật khẩu của App Nhân viên. */
export function StaffAuthShell({
  animatedLogo = false,
  showBack = false,
  onBack,
  subtitle,
  children,
}: StaffAuthShellProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const scrollRef = useRef<ScrollView>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [playIntro] = useState(() => animatedLogo && !hasStaffIntroPlayed());

  useEffect(() => {
    if (animatedLogo && playIntro) markStaffIntroPlayed();
  }, [animatedLogo, playIntro]);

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

  const isWide = width >= 840 && width > height;
  // Chừa đủ chỗ cho đôi cánh rộng 1,8 lần logo ở màn dọc và màn ngang
  const maxLogoBySpan = isWide
    ? Math.floor((width * 0.42) / 1.8)
    : Math.floor((width - 48) / 1.8);
  const baseLogo = isWide ? Math.min(200, maxLogoBySpan) : Math.min(168, maxLogoBySpan);
  const logoSize = keyboardOpen && !isWide ? Math.max(92, Math.floor(baseLogo * 0.6)) : baseLogo;
  const wingBoxWidth = Math.ceil(logoSize * 1.8);

  const brandBlock = (
    <View
      style={[
        styles.brand,
        isWide ? styles.brandWide : styles.brandNarrow,
        keyboardOpen && !isWide && styles.brandCompact,
      ]}
    >
      <View style={[styles.logoSlot, { width: wingBoxWidth, height: logoSize }]}>
        {animatedLogo ? <LogoIntro size={logoSize} play={playIntro} /> : <Logo size={logoSize} />}
      </View>
      <Txt weight="bold" size={isWide ? 28 : keyboardOpen ? 20 : 25} color={colors.trangNga} align="center">
        TicketBus Nhân viên
      </Txt>
      {subtitle && !(keyboardOpen && !isWide) ? (
        <Txt size={14} color={colors.trangNga} align="center" style={styles.subtitle}>
          {subtitle}
        </Txt>
      ) : null}
    </View>
  );

  const cardBlock = (
    <GlassSurface tone="light" radius={32} style={[styles.card, isWide && styles.cardWide]}>
      <View style={styles.cardInner}>{children}</View>
    </GlassSurface>
  );

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior="padding"
      enabled={keyboardOpen}
      keyboardVerticalOffset={-insets.bottom}
    >
      <SystemBars style="light" />
      <Backdrop drum={false} />
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(insets.top, 20) + (showBack ? 40 : 0),
            paddingBottom: Math.max(insets.bottom, 24),
          },
          isWide && styles.scrollWide,
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {isWide ? (
          <View style={styles.wideRow}>
            <View style={styles.wideLeft}>{brandBlock}</View>
            <View style={styles.wideRight}>{cardBlock}</View>
          </View>
        ) : (
          <View style={styles.narrowCol}>
            {brandBlock}
            {cardBlock}
          </View>
        )}
      </ScrollView>

      {showBack && onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          onPress={onBack}
          hitSlop={8}
          style={[styles.backBtn, { top: Math.max(insets.top, 12), left: Math.max(insets.left, 14) }]}
        >
          <Icon name="back" size={24} color={colors.trangNga} />
        </Pressable>
      ) : null}
    </KeyboardAvoidingView>
  );
}

export interface AuthInputProps extends TextInputProps {
  label: string;
  error?: string;
  passwordToggle?: boolean;
}

/** Ô nhập có hỗ trợ forwardRef (để Next nhảy ô) và nút Hiện/Ẩn mật khẩu. */
export const AuthInput = React.forwardRef<RNTextInput, AuthInputProps>(function AuthInput(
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
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhDongCo },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 18,
  },
  scrollWide: {
    paddingHorizontal: 36,
  },
  narrowCol: {
    width: "100%",
    alignItems: "center",
    gap: 22,
  },
  wideRow: {
    width: "100%",
    maxWidth: 1080,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 40,
  },
  wideLeft: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  wideRight: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  brand: {
    alignItems: "center",
    gap: 10,
  },
  brandNarrow: {
    paddingTop: 8,
  },
  brandCompact: {
    gap: 6,
    paddingTop: 0,
  },
  brandWide: {
    gap: 14,
  },
  logoSlot: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "visible",
  },
  subtitle: { opacity: 0.86 },
  card: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  cardWide: {
    maxWidth: 480,
  },
  cardInner: {
    paddingHorizontal: 22,
    paddingVertical: 24,
    gap: 14,
  },
  backBtn: {
    position: "absolute",
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(6,40,28,0.45)",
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
