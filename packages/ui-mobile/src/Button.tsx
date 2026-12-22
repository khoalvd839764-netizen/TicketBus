import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { buttonHeights, colors, fontSizes, radii, space } from "@ticketbus/tokens";
import { Txt } from "./typography";

/** Tên theo component "Nút" trên Figma. Kiểu "Khóa" tự áp khi `disabled`. */
export type ButtonVariant = "primary" | "accent" | "outline" | "soft" | "danger" | "onDark";

const looks: Record<ButtonVariant | "disabled", { bg: string; fg: string; border?: string }> = {
  primary: { bg: colors.xanhXeBuyt, fg: colors.trangNga }, // Chính
  accent: { bg: colors.vangDong, fg: colors.muc }, // Nhấn
  outline: { bg: colors.trangNga, fg: colors.xanhXeBuyt, border: colors.xanhXeBuyt }, // Viền
  soft: { bg: colors.khoiNen, fg: colors.xanhXeBuyt }, // Nhẹ
  danger: { bg: colors.trangNga, fg: colors.tuChoi, border: colors.tuChoi }, // Nguy hiểm
  onDark: { bg: colors.xanhDongCo, fg: colors.trangNga, border: colors.vangDong }, // Trên nền tối
  disabled: { bg: colors.duongKe, fg: colors.chuPhu }, // Khóa
};

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  /** Nút thấp, dùng trong bảng và danh sách. */
  compact?: boolean;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({ label, onPress, variant = "primary", compact, disabled, loading, style }: ButtonProps) {
  const look = looks[disabled ? "disabled" : variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: look.bg,
          borderColor: look.border ?? look.bg,
          minHeight: compact ? buttonHeights.inTable : buttonHeights.default,
          opacity: pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <Txt weight="bold" size={compact ? fontSizes.caption : fontSizes.sectionTitle} color={look.fg} align="center">
          {label}
        </Txt>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.button,
    borderWidth: 1.5,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    alignItems: "center",
    justifyContent: "center",
  },
});
