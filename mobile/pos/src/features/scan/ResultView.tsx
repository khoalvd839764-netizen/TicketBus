import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, Icon, Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "../common/layout";
import type { Flash } from "../../lib/api";
import { formatTime, formatVnd } from "../../lib/format";
import { exitHint, reasonOf } from "../../lib/outcome";

interface Look {
  bg: string;
  fg: string;
  icon: "check" | "x" | "kid" | "warn";
  title: string;
  line: string;
  note: string;
}

function lookOf({ outcome: o, age, children }: Flash, policy: Record<string, string> | null): Look {
  const green = { bg: colors.hopLe, fg: colors.trangNga, icon: "check" as const };
  if (o.color === "RED") {
    const [line, note] = reasonOf(o.code);
    return { bg: colors.tuChoi, fg: colors.trangNga, icon: "x", title: "TỪ CHỐI", line, note: o.rejectCode === "METHOD_NOT_SUPPORTED" ? "Máy chủ chưa hỗ trợ cách này" : note };
  }
  if (o.color === "YELLOW") {
    const note = o.previousAt ? `Đã quẹt lúc ${formatTime(o.previousAt)} trong chuyến này` : "Đã quẹt trong chuyến này";
    return { bg: colors.daQuet, fg: colors.muc, icon: "warn", title: "ĐÃ QUẸT", line: "Không trừ tiền", note };
  }
  if (o.method === "CCCD") {
    const fare = o.fare ? formatVnd(o.fare) : "miễn vé";
    const min = policy?.ELDERLY_MIN_AGE;
    return { ...green, title: "CAO TUỔI", line: age ? `${age} tuổi, ${fare}` : fare, note: min ? `Miễn vé từ ${min} tuổi` : "" };
  }
  // Xét trước `pending`: mất mạng vẫn phải hiện to "TRẺ EM" để nhân viên nhìn đúng người
  if (o.method === "CHILD_QR" || o.method === "COMPANION") {
    const kid = { ...green, icon: "kid" as const, title: "TRẺ EM" };
    const total = o.fare === null ? null : o.fare * (children ?? 1);
    const amount = total === null ? "Tính sau" : total === 0 ? "Miễn vé" : children ? `${children} trẻ, ${formatVnd(total)}` : `Đồng giá ${formatVnd(total)}`;
    const line = o.pending ? (o.pending === "offline" ? "Đang mất mạng" : "Đang chờ máy chủ") : amount;
    return { ...kid, line, note: "Trừ ví phụ huynh\nNhìn khách có đúng là trẻ em" };
  }
  if (o.pending) {
    const offline = o.pending === "offline";
    return {
      ...green,
      title: "ĐÃ GHI NHẬN",
      line: offline ? "Đang mất mạng" : "Đang chờ máy chủ",
      note: o.method === "MANUAL_FREE" ? "Lượt miễn vé" : offline ? "Tiền được tính khi có mạng lại" : "Tiền được tính khi máy chủ trả lời",
    };
  }
  if (o.method === "MANUAL_FREE") return { ...green, title: "HỢP LỆ", line: "Lượt thủ công, 0đ", note: "" };
  const fare = o.fare === null ? "" : o.fare === 0 ? "Miễn vé" : o.isMaxFare ? `Thu tối đa ${formatVnd(o.fare)}` : formatVnd(o.fare);
  return { ...green, title: "HỢP LỆ", line: fare, note: o.isMaxFare ? exitHint(o.exitMethods) : "" };
}

/** Kết quả toàn màn: C1–C5, E1. Chạm vào đâu cũng về màn quét. */
export function ResultView({
  flash,
  policy,
  onClose,
  onAddChildren,
  onSell,
}: {
  flash: Flash;
  policy: Record<string, string> | null;
  onClose: () => void;
  onAddChildren?: () => void;
  onSell?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { wide } = useLayout();
  const look = lookOf(flash, policy);
  const dark = look.fg === colors.muc;
  const red = flash.outcome.color === "RED";
  const badge = (
    <View style={[styles.badge, wide && styles.badgeWide, { borderColor: look.fg, backgroundColor: dark ? "rgba(19,36,27,0.16)" : "rgba(255,253,247,0.16)" }]}>
      {look.icon === "warn" ? (
        <View style={styles.bang}>
          <View style={[styles.bangBar, { backgroundColor: look.fg }]} />
          <View style={[styles.bangDot, { backgroundColor: look.fg }]} />
        </View>
      ) : (
        <Icon name={look.icon} size={138} color={look.fg} />
      )}
    </View>
  );
  const actions = (
    <>
      {red && onSell ? <Button variant="outline" label="Bán vé lẻ" onPress={onSell} /> : null}
      {!red && onAddChildren ? <Button variant="outline" label="+ Trẻ em đi cùng" onPress={onAddChildren} /> : null}
    </>
  );

  if (wide) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: look.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }]}>
        <Pressable
          style={styles.wideWrap}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={`${look.title}. ${look.line}. Chạm để quét tiếp`}
        >
          <View style={styles.wideLeft}>{badge}</View>
          <View style={styles.wideRight}>
            <Txt weight="bold" size={44} leading={1.5} color={look.fg} maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit style={styles.wide}>
              {look.title}
            </Txt>
            {look.line ? (
              <Txt weight="bold" size={26} color={look.fg}>
                {look.line}
              </Txt>
            ) : null}
            {look.note ? (
              <Txt size={17} color={look.fg} leading={1.5} style={styles.note}>
                {look.note}
              </Txt>
            ) : null}
            <View style={styles.wideActions}>{actions}</View>
          </View>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: look.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }]}>
      <ScrollView contentContainerStyle={styles.grow}>
        <Pressable style={styles.body} onPress={onClose} accessibilityRole="button" accessibilityLabel={`${look.title}. ${look.line}. Chạm để quét tiếp`}>
          {badge}
          <Txt weight="bold" size={44} leading={1.5} color={look.fg} align="center" maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit style={styles.wide}>
            {look.title}
          </Txt>
          {look.line ? (
            <Txt weight="bold" size={26} color={look.fg} align="center">
              {look.line}
            </Txt>
          ) : null}
          {look.note ? (
            <Txt size={17} color={look.fg} align="center" leading={1.5} style={styles.note}>
              {look.note}
            </Txt>
          ) : null}
        </Pressable>
      </ScrollView>
      <View style={styles.actions}>{actions}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flexGrow: 1 },
  body: { flex: 1, alignItems: "center", paddingTop: 20, paddingHorizontal: 20, gap: 14 },
  wideWrap: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: 40, gap: 40 },
  wideLeft: { alignItems: "center", justifyContent: "center" },
  wideRight: { flex: 1, maxWidth: 520, gap: 14 },
  wideActions: { marginTop: 12, gap: 10 },
  wide: { alignSelf: "stretch" },
  badge: { width: 236, height: 236, borderRadius: 66, borderWidth: 4, alignItems: "center", justifyContent: "center", marginBottom: 16 },
  badgeWide: { marginBottom: 0 },
  bang: { alignItems: "center", gap: 18 },
  bangBar: { width: 17, height: 88, borderRadius: 9 },
  bangDot: { width: 20, height: 20, borderRadius: 10 },
  note: { marginTop: 10 },
  actions: { paddingHorizontal: 20 },
});
