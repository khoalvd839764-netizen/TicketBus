import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, Button, GlassPanel, Icon, RouteBadge, Txt, type IconName } from "@ticketbus/ui-mobile";
import { Backdrop, TabBar } from "../common/ui";
import { formatMoney } from "./money";

export interface HomeData {
  name: string;
  balance: number;
  /** Trần giá trong ngày; rỗng khi trần đang tắt. */
  dayCap?: { spent: number; limit: number };
  pass?: { routeRef: string; title: string; note: string };
  frequentRoutes: string[];
  /** H3: đang trên xe, còn chờ xác nhận xuống. */
  activeTrip?: { routeRef: string; boarded: string; paid: string; app: boolean; reader: boolean };
  /** J1: chưa đủ tiền lên xe. J2: đang nợ. */
  alert?: "low" | "debt";
  /** Ghi chú trong mặt kính (J2). */
  note?: string;
}

export type HomeAction = "topUp" | "wallet" | "debtTrip" | "pass" | "exit" | "qr" | "buyPass" | "previewFare" | "cards" | "children" | `route:${string}`;

// Chiều cao phần còn lại của màn khi không tính mặt kính, đo trên màn 360×800
const CONTENT_WITHOUT_GLASS = 322;
const BANNER_SPACE = 104;
/** Ba vạch chỉ là thanh tiến độ tới trần, không phải số lượt. */
const CAP_SEGMENTS = 3;

const SHORTCUTS: { action: HomeAction; label: string; icon: IconName }[] = [
  { action: "buyPass", label: "Mua vé tháng", icon: "ticket" },
  { action: "previewFare", label: "Xem trước giá", icon: "price" },
  { action: "cards", label: "Thẻ NFC", icon: "nfc" },
  { action: "children", label: "Vé cho con", icon: "kid" },
];

/** Khung Figma H1, J1, J2. Chỉ giao diện; dữ liệu và điều hướng do route đưa vào. */
export function HomeScreen({
  data,
  banner,
  refreshing,
  onRefresh,
  onAction,
}: {
  data: HomeData;
  banner?: React.ReactNode;
  refreshing: boolean;
  onRefresh: () => void;
  onAction: (action: HomeAction) => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { dayCap, pass, alert, activeTrip } = data;
  const barSpace = BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG + insets.bottom + 10;
  // Máy thấp thì thu mặt kính lại, để dòng cuối không bị nút Mã QR che
  const fit = height - insets.top - 12 - CONTENT_WITHOUT_GLASS - barSpace - (banner ? BANNER_SPACE : 0);
  const glassHeight = alert ? 250 : Math.max(250, Math.min(316, fit));
  const filled = dayCap ? Math.floor((Math.min(dayCap.spent, dayCap.limit) / dayCap.limit) * CAP_SEGMENTS + 1e-6) : 0;

  return (
    <View style={styles.screen}>
      <Backdrop />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: barSpace }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.xanhXeBuyt]} />}
      >
        <Txt weight="bold" size={22} color={colors.trangNga} leading={1.27} style={styles.hello}>
          Chào {data.name}
        </Txt>

        {banner}

        {activeTrip ? (
          <>
            <GlassPanel radius={52} style={styles.trip}>
              <Txt size={14} color={colors.trangNga}>Chuyến đang đi</Txt>
              <Txt weight="number" size={42} color={colors.vangDong}>Tuyến {activeTrip.routeRef}</Txt>
              <Txt weight="bold" size={17} color={colors.trangNga}>{activeTrip.boarded}</Txt>
              <Txt size={14} color={colors.trangNga}>{activeTrip.paid}</Txt>
              {activeTrip.app ? <Button label="Tôi đã xuống xe" variant="accent" onPress={() => onAction("exit")} /> : null}
              {activeTrip.reader ? <Button label="Quẹt ở cửa sau bằng QR" variant="onDark" onPress={() => onAction("qr")} /> : null}
            </GlassPanel>
            <Pressable style={styles.pass} onPress={() => onAction("wallet")} accessibilityRole="button">
              <View style={styles.passText}>
                <Txt size={14} color={colors.trangNga}>Số dư</Txt>
                <Txt weight="number" size={34} color={colors.trangNga}>{formatMoney(data.balance)}</Txt>
              </View>
              <Button compact label={alert === "debt" ? "Trả nợ" : "Nạp tiền"} variant="accent" onPress={() => onAction("topUp")} />
            </Pressable>
          </>
        ) : (
          <>
        <Pressable onPress={() => onAction("wallet")} accessibilityRole="button" accessibilityHint="Mở lịch sử ví">
          <GlassPanel drum radius={60} style={[styles.glass, { minHeight: glassHeight }]}>
            <Txt weight="medium" size={15} color={colors.trangNga}>
              Số dư
            </Txt>
            <Txt
              weight="number"
              size={alert ? 56 : 60}
              color={colors.trangNga}
              leading={1.12}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={1.15}
              accessibilityLabel={`Số dư ${formatMoney(data.balance)}`}
            >
              {formatMoney(data.balance)}
            </Txt>
            {dayCap ? (
              <>
                <View style={styles.capRow}>
                  {Array.from({ length: CAP_SEGMENTS }, (_, i) => (
                    <View key={i} style={[styles.cap, i < filled ? styles.capOn : styles.capOff]} />
                  ))}
                </View>
                <Txt size={13} color={colors.trangNga} leading={1.25} style={styles.capNote}>
                  Hôm nay đã đi {formatMoney(dayCap.spent)}, tối đa {formatMoney(dayCap.limit)}
                </Txt>
              </>
            ) : null}
            {data.note ? (
              <Txt size={14} color={colors.trangNga} style={styles.capNote}>
                {data.note}
              </Txt>
            ) : null}
          </GlassPanel>
        </Pressable>

        {alert === "debt" ? (
          <>
            <Button label="Nạp để trả nợ" variant="accent" onPress={() => onAction("topUp")} />
            <Button label="Xem lượt này" variant="onDark" onPress={() => onAction("debtTrip")} />
          </>
        ) : (
          <Button label="Nạp tiền" variant="accent" onPress={() => onAction("topUp")} />
        )}

          </>
        )}

        {alert ? null : (
          <>
            {pass ? (
              <Pressable style={styles.pass} onPress={() => onAction("pass")} accessibilityRole="button">
                <RouteBadge refCode={pass.routeRef} large />
                <View style={styles.passText}>
                  <Txt weight="semibold" color={colors.trangNga}>
                    {pass.title}
                  </Txt>
                  <Txt size={14} color={colors.trangNga}>
                    {pass.note}
                  </Txt>
                </View>
                <Icon name="chev" size={20} color={colors.vangDong} />
              </Pressable>
            ) : null}

            <View style={styles.shortcuts}>
              {SHORTCUTS.map((item) => (
                <Pressable key={item.action} style={styles.shortcut} onPress={() => onAction(item.action)} accessibilityRole="button">
                  <View style={styles.shortcutIcon}>
                    <Icon name={item.icon} color={colors.vangDong} />
                  </View>
                  <Txt weight="medium" size={12} color={colors.trangNga} align="center" maxFontSizeMultiplier={1.3}>
                    {item.label}
                  </Txt>
                </Pressable>
              ))}
            </View>

            {data.frequentRoutes.length > 0 ? (
              <View style={styles.frequent}>
                <Txt weight="medium" size={14} color={colors.trangNga} style={styles.frequentLabel}>
                  Tuyến hay đi
                </Txt>
                {data.frequentRoutes.slice(0, 3).map((ref) => (
                  <Pressable key={ref} onPress={() => onAction(`route:${ref}`)} accessibilityRole="button">
                    <RouteBadge refCode={ref} large style={styles.frequentBadge} />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      <TabBar active="home" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  content: { paddingHorizontal: 14, gap: 12 },
  hello: { marginLeft: 10, marginBottom: 4 },
  glass: { justifyContent: "flex-end" },
  capRow: { flexDirection: "row", gap: 6 },
  cap: { flex: 1, height: 6, borderRadius: 3 },
  capOn: { backgroundColor: colors.vangDong },
  capOff: { backgroundColor: colors.trangNga, opacity: 0.28 },
  capNote: { marginTop: 10 },
  pass: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 68,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.button,
    backgroundColor: "rgba(6,40,28,0.6)",
  },
  passText: { flex: 1 },
  trip: { gap: 10, padding: 22 },
  shortcuts: { flexDirection: "row", gap: 6, marginTop: 2 },
  shortcut: { flex: 1, alignItems: "center", gap: 6 },
  shortcutIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: "rgba(255,253,247,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  frequent: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14 },
  frequentLabel: { flex: 1, marginLeft: 10 },
  frequentBadge: { width: 66 },
});
