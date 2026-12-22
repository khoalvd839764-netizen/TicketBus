import React from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { alerts, badges, colors, fontSizes, radii, space } from "@ticketbus/tokens";
import { Icon } from "./Icon";
import { Txt } from "./typography";

export type BadgeTone = "tot" | "cho" | "xau" | "trungTinh";

export function StatusBadge({ label, tone = "trungTinh" }: { label: string; tone?: BadgeTone }) {
  return (
    <View style={[styles.badge, { backgroundColor: badges[tone].bg }]}>
      <Txt weight="semibold" size={fontSizes.label} color={badges[tone].fg} leading={1.25}>
        {label}
      </Txt>
    </View>
  );
}

/** Bảng số tuyến: nền tối, số màu đồng trên mọi nền. */
export function RouteBadge({ refCode, large, style }: { refCode: string; large?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.route, large && styles.routeLarge, style]} accessibilityLabel={`Tuyến ${refCode}`}>
      <Txt weight="number" size={large ? 26 : 24} color={colors.vangDong} leading={1.2} maxFontSizeMultiplier={1.3}>
        {refCode}
      </Txt>
    </View>
  );
}

/** `nhac`: nhắc nhở. `chan`: đang bị chặn, phải xử lý. */
export function Alert({ title, message, tone = "nhac" }: { title: string; message?: string; tone?: "nhac" | "chan" }) {
  const look = alerts[tone];
  return (
    <View style={[styles.alert, { backgroundColor: look.bg }]} accessibilityRole="alert">
      <Txt weight="semibold" size={fontSizes.sectionTitle} color={look.fg}>
        {title}
      </Txt>
      {message ? <Txt size={fontSizes.caption}>{message}</Txt> : null}
    </View>
  );
}

/** Ai đang dùng máy, thuộc đơn vị nào, máy nào. */
export function SessionCard({ userName, unitLine, deviceName }: { userName: string; unitLine: string; deviceName?: string | null }) {
  return (
    <View style={styles.session}>
      <View style={styles.sessionIcon}>
        <Icon name="shield" size={22} color={colors.vangDong} />
      </View>
      <View style={styles.sessionText}>
        <Txt weight="semibold" leading={1.4}>
          {userName}
        </Txt>
        <Txt weight="semibold" size={fontSizes.caption} color={colors.xanhXeBuyt} leading={1.4}>
          {unitLine}
        </Txt>
        {deviceName ? (
          <Txt size={fontSizes.label} color={colors.chuPhu} leading={1.4}>
            {deviceName}
          </Txt>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignSelf: "flex-start", borderRadius: radii.badge, paddingHorizontal: space.md, paddingVertical: 5 },
  route: {
    alignSelf: "flex-start",
    minWidth: 60,
    height: 40,
    paddingHorizontal: space.sm,
    borderRadius: radii.routeBadge,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
  },
  routeLarge: { height: 44, minWidth: 56 },
  alert: { borderRadius: 14, paddingHorizontal: 18, paddingVertical: 18, gap: space.xs },
  session: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radii.button,
    borderWidth: 1.2,
    borderColor: colors.xanhXeBuyt,
    backgroundColor: colors.khoiNen,
  },
  sessionIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
  },
  sessionText: { flex: 1 },
});
