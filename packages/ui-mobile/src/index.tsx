import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput as RNTextInput,
  TextInputProps,
  View,
  ViewStyle,
} from "react-native";
import { badges, buttonHeights, colors, fontSizes, fonts, glass, radii, space } from "@ticketbus/tokens";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "glass"
  | "danger"
  | "ghost"
  | "warning"
  | "table";

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  style,
}: ButtonProps) {
  const variantStyles = {
    primary: { bg: colors.xanhXeBuyt, fg: colors.trangNga, border: colors.xanhXeBuyt },
    secondary: { bg: colors.khoiNen, fg: colors.muc, border: colors.duongKe },
    glass: { bg: colors.xanhDongCo, fg: colors.vangDong, border: colors.vangDong },
    danger: { bg: colors.tuChoi, fg: colors.trangNga, border: colors.tuChoi },
    ghost: { bg: "transparent", fg: colors.xanhXeBuyt, border: "transparent" },
    warning: { bg: colors.daQuet, fg: colors.muc, border: colors.daQuet },
    table: { bg: colors.xanhXeBuyt, fg: colors.trangNga, border: colors.xanhXeBuyt },
  }[variant];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.buttonBase,
        {
          backgroundColor: variantStyles.bg,
          borderColor: variantStyles.border,
          minHeight: variant === "table" ? buttonHeights.inTable : buttonHeights.default,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variantStyles.fg} />
      ) : (
        <Text
          style={[
            styles.buttonText,
            { color: variantStyles.fg, fontSize: variant === "table" ? fontSizes.caption : fontSizes.body },
          ]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export interface TbTextInputProps extends TextInputProps {
  label?: string;
  error?: string;
}

export function TextInput({ label, error, style, ...rest }: TbTextInputProps) {
  return (
    <View style={styles.inputWrap}>
      {label ? <Text style={styles.inputLabel}>{label}</Text> : null}
      <RNTextInput
        placeholderTextColor={colors.chuPhu}
        style={[
          styles.input,
          { borderColor: error ? colors.tuChoi : colors.duongKe },
          style,
        ]}
        {...rest}
      />
      {error ? <Text style={styles.inputError}>{error}</Text> : null}
    </View>
  );
}

export type BadgeTone = "tot" | "cho" | "xau" | "trungTinh";

export function StatusBadge({ label, tone = "trungTinh" }: { label: string; tone?: BadgeTone }) {
  const pair = badges[tone];
  return (
    <View style={[styles.badge, { backgroundColor: pair.bg }]}>
      <Text style={[styles.badgeText, { color: pair.fg }]}>{label}</Text>
    </View>
  );
}

export function RouteBadge({ refCode, dark = false }: { refCode: string; dark?: boolean }) {
  return (
    <View
      style={[
        styles.routeBadge,
        { backgroundColor: dark ? colors.vangDong : colors.xanhXeBuyt },
      ]}
    >
      <Text style={[styles.routeBadgeText, { color: dark ? colors.xanhDongCo : colors.trangNga }]}>
        {refCode}
      </Text>
    </View>
  );
}

export function Alert({
  title,
  message,
  tone = "trungTinh",
}: {
  title: string;
  message?: string;
  tone?: BadgeTone;
}) {
  const pair = badges[tone];
  return (
    <View style={[styles.alert, { backgroundColor: pair.bg, borderLeftColor: pair.fg }]}>
      <Text style={[styles.alertTitle, { color: pair.fg }]}>{title}</Text>
      {message ? <Text style={[styles.alertBody, { color: colors.muc }]}>{message}</Text> : null}
    </View>
  );
}

export function GlassPanel({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.glassPanel, style]}>{children}</View>;
}

export function SessionCard({
  userName,
  roleLabel,
  companyName,
  deviceName,
}: {
  userName: string;
  roleLabel: string;
  companyName?: string | null;
  deviceName?: string | null;
}) {
  return (
    <View style={styles.sessionCard}>
      <View style={styles.sessionRow}>
        <Text style={styles.sessionName}>{userName}</Text>
        <StatusBadge label={roleLabel} tone="tot" />
      </View>
      {companyName ? <Text style={styles.sessionMeta}>Đơn vị: {companyName}</Text> : null}
      {deviceName ? <Text style={styles.sessionMeta}>Thiết bị: {deviceName}</Text> : null}
    </View>
  );
}

export interface BottomBarItem {
  key: string;
  label: string;
  icon: string;
}

export function BottomBar({
  items,
  activeKey,
  onSelect,
}: {
  items: BottomBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  return (
    <View style={styles.bottomBar}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <Pressable key={item.key} onPress={() => onSelect(item.key)} style={styles.bottomBarItem}>
            <Text style={[styles.bottomBarIcon, { color: active ? colors.xanhXeBuyt : colors.chuPhu }]}>
              {item.icon}
            </Text>
            <Text
              style={[
                styles.bottomBarLabel,
                { color: active ? colors.xanhXeBuyt : colors.chuPhu, fontWeight: active ? "700" : "500" },
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const ICON_GLYPHS: Record<string, string> = {
  home: "⌂",
  bus: "🚌",
  qr: "▣",
  wallet: "₫",
  card: "▭",
  bell: "🔔",
  check: "✓",
  lock: "🔒",
  clock: "◷",
  menu: "☰",
  back: "‹",
  shield: "◆",
};

export function Icon({
  name,
  size = 20,
  color = colors.muc,
}: {
  name: keyof typeof ICON_GLYPHS | string;
  size?: number;
  color?: string;
}) {
  return (
    <Text style={{ fontSize: size, color, lineHeight: Math.round(size * 1.2) }}>
      {ICON_GLYPHS[name] ?? "•"}
    </Text>
  );
}

const styles = StyleSheet.create({
  buttonBase: {
    borderRadius: radii.button,
    borderWidth: 1.5,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: fonts.body,
    fontWeight: "600",
    textAlign: "center",
  },
  inputWrap: {
    gap: space.xs,
  },
  inputLabel: {
    fontFamily: fonts.body,
    fontSize: fontSizes.caption,
    fontWeight: "600",
    color: colors.muc,
  },
  input: {
    backgroundColor: colors.trangNga,
    borderWidth: 1.5,
    borderRadius: radii.input,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 48,
    fontFamily: fonts.body,
    fontSize: fontSizes.body,
    color: colors.muc,
  },
  inputError: {
    fontFamily: fonts.body,
    fontSize: fontSizes.label,
    color: colors.tuChoi,
  },
  badge: {
    borderRadius: radii.badge,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    alignSelf: "flex-start",
  },
  badgeText: {
    fontFamily: fonts.body,
    fontSize: fontSizes.label,
    fontWeight: "700",
  },
  routeBadge: {
    borderRadius: radii.routeBadge,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    minWidth: 52,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  routeBadgeText: {
    fontFamily: fonts.number,
    fontSize: fontSizes.sectionTitle,
    fontWeight: "700",
    lineHeight: Math.round(fontSizes.sectionTitle * 1.2),
  },
  alert: {
    borderRadius: radii.input,
    borderLeftWidth: 4,
    padding: space.md,
    gap: space.xs,
  },
  alertTitle: {
    fontFamily: fonts.body,
    fontSize: fontSizes.caption,
    fontWeight: "700",
  },
  alertBody: {
    fontFamily: fonts.body,
    fontSize: fontSizes.caption,
    lineHeight: 20,
  },
  glassPanel: {
    backgroundColor: glass.bg,
    borderColor: glass.borderColors[0],
    borderWidth: glass.borderWidth,
    borderRadius: radii.glass,
    padding: space.xl,
    gap: space.md,
  },
  sessionCard: {
    backgroundColor: colors.trangNga,
    borderColor: colors.duongKe,
    borderWidth: 1,
    borderRadius: radii.input,
    padding: space.md,
    gap: space.xs,
  },
  sessionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: space.sm,
  },
  sessionName: {
    fontFamily: fonts.body,
    fontSize: fontSizes.body,
    fontWeight: "700",
    color: colors.muc,
    flexShrink: 1,
  },
  sessionMeta: {
    fontFamily: fonts.body,
    fontSize: fontSizes.label,
    color: colors.chuPhu,
  },
  bottomBar: {
    flexDirection: "row",
    backgroundColor: colors.trangNga,
    borderTopWidth: 1,
    borderTopColor: colors.duongKe,
    paddingVertical: space.sm,
    paddingHorizontal: space.xs,
  },
  bottomBarItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    paddingVertical: space.xs,
  },
  bottomBarIcon: {
    fontSize: 18,
  },
  bottomBarLabel: {
    fontFamily: fonts.body,
    fontSize: fontSizes.label,
  },
});
