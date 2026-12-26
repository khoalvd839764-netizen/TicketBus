import React from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { badges, colors, radii } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, Button, GlassPanel, Icon, RouteBadge, Txt, type IconName } from "@ticketbus/ui-mobile";
import { Backdrop, FROSTED, TabBar } from "../common/ui";
import { Glare } from "./Glare";
import { formatMoney } from "./money";

export interface HomeData {
  name: string;
  balance: number;
  /** Trần giá trong ngày; rỗng khi trần đang tắt hoặc hôm nay chưa đi lượt nào. */
  dayCap?: { spent: number; limit: number };
  pass?: { routeRef?: string; title: string; note: string };
  frequentRoutes: Array<{ id: string; ref: string; name: string; note?: string }>;
  /** H3: đang trên xe, còn chờ xác nhận xuống. */
  activeTrip?: { routeRef: string; boarded: string; paid: string; app: boolean; reader: boolean };
  /** J1: chưa đủ tiền lên xe. J2: đang nợ. */
  alert?: "low" | "debt";
  /** Ghi chú trong thẻ ví (J2). */
  note?: string;
  /** Thẻ đối tượng ưu tiên; chưa tải được thì bỏ trống. */
  priority?: { title: string; note: string };
  recentTrips?: Array<{ id: string; title: string; note: string; amount: string }>;
  unread?: number;
  /** Một phần danh sách tuyến công khai, để khách mới cũng có chỗ bắt đầu. */
  browseRoutes?: Array<{ id: string; ref: string; name: string; fare: number; byStops: boolean }>;
}

export type HomeAction =
  | "topUp" | "wallet" | "debtTrip" | "pass" | "exit" | "qr" | "buyPass" | "previewFare" | "routes"
  | "search" | "priority" | "trips" | "notifications" | `route:${string}` | `trip:${string}`;

/** Từ chiều ngang này (máy tính bảng) thì chia hai cột. */
const WIDE_WIDTH = 600;
/** Phần nền xanh thò xuống dưới mép trên của thẻ đầu tiên. */
const OVERLAP = 36;

const SHORTCUTS: { action: HomeAction; label: string; icon: IconName }[] = [
  { action: "qr", label: "Mã lên xe", icon: "qr" },
  { action: "buyPass", label: "Mua vé", icon: "ticket" },
  { action: "routes", label: "Tra tuyến", icon: "bus" },
  { action: "previewFare", label: "Xem giá", icon: "price" },
];

/**
 * Trang chủ theo hướng người dùng chốt 2026-12-24 (docs/07-ui-ux), thay khung H1; giữ các trạng thái H3, J1, J2.
 * Chỉ giao diện; dữ liệu và điều hướng do route đưa vào.
 */
export function HomeScreen({
  data,
  banner,
  loading = false,
  refreshing,
  onRefresh,
  onAction,
}: {
  data: HomeData;
  banner?: React.ReactNode;
  /** Chưa có số dư: giữ nguyên khung màn, để trống chỗ số dư. */
  loading?: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onAction: (action: HomeAction) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Máy thấp thì thu thẻ số dư, để hàng nút không khuất dưới thanh tab
  const walletHeight = height < 740 ? 230 : 300;
  const wide = width >= WIDE_WIDTH;
  const { dayCap, pass, alert, activeTrip, priority, recentTrips, unread, browseRoutes } = data;
  const barSpace = BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG + insets.bottom + 12;
  const used = dayCap ? Math.min(1, dayCap.spent / dayCap.limit) : 0;

  return (
    <View style={styles.screen}>
      {/* Thẻ số dư đã có trống đồng nên nền chỉ còn quầng sáng */}
      <Backdrop drum={false} />
      <ScrollView
        contentContainerStyle={{ paddingBottom: barSpace }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.xanhXeBuyt]} progressViewOffset={insets.top} />}
      >
        <View style={[styles.hero, { paddingTop: insets.top + 12 }]}>
          <View style={styles.row}>
            <Txt weight="medium" size={16} color={colors.trangNga} style={styles.flex}>
              Chào {data.name}
            </Txt>
            <Pressable
              style={styles.bell}
              onPress={() => onAction("notifications")}
              accessibilityRole="button"
              accessibilityLabel={unread ? `Thông báo, ${unread} chưa đọc` : "Thông báo"}
            >
              <Icon name="bell" size={24} color={colors.trangNga} />
              {unread ? (
                <View style={styles.count}>
                  <Txt weight="bold" size={11} color={colors.muc} leading={1.3} maxFontSizeMultiplier={1.2}>
                    {unread > 9 ? "9+" : unread}
                  </Txt>
                </View>
              ) : null}
            </Pressable>
          </View>
          <Txt weight="bold" size={wide ? 28 : 22} color={colors.trangNga} leading={1.3}>
            Hôm nay bạn đi đâu?
          </Txt>
          <Pressable style={styles.search} onPress={() => onAction("search")} accessibilityRole="button">
            <Icon name="search" size={22} color={colors.xanhXeBuyt} />
            <Txt size={16} color={colors.chuPhu}>
              Nhập nơi đến
            </Txt>
          </Pressable>
        </View>

        <View style={styles.body}>
          {banner ? <View style={styles.banner}>{banner}</View> : null}

          <View style={wide ? styles.columns : styles.stack}>
            <View style={wide ? styles.column : styles.stack}>
              {activeTrip ? (
                <View style={[styles.card, styles.trip]}>
                  <Txt size={14} color={colors.trangNga}>
                    Chuyến đang đi
                  </Txt>
                  <Txt weight="number" size={42} color={colors.vangDong}>
                    Tuyến {activeTrip.routeRef}
                  </Txt>
                  <Txt weight="bold" size={17} color={colors.trangNga}>
                    {activeTrip.boarded}
                  </Txt>
                  <Txt size={14} color={colors.trangNga}>
                    {activeTrip.paid}
                  </Txt>
                  {activeTrip.app ? <Button label="Xuống xe" variant="accent" onPress={() => onAction("exit")} /> : null}
                  {activeTrip.reader ? <Button label="Quẹt ở cửa sau bằng QR" variant="onDark" onPress={() => onAction("qr")} /> : null}
                </View>
              ) : null}

              <GlassPanel drum radius={48} style={[styles.wallet, { minHeight: walletHeight }]}>
                <Pressable onPress={() => onAction("wallet")} accessibilityRole="button" accessibilityHint="Mở lịch sử ví">
                  <Txt weight="medium" size={15} color={colors.trangNga}>
                    Số dư
                  </Txt>
                  {loading ? (
                    <View style={styles.blank} accessible accessibilityLabel="Đang tải số dư" />
                  ) : (
                    <Txt
                      weight="number"
                      size={alert ? 52 : 56}
                      color={colors.trangNga}
                      leading={1.12}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      maxFontSizeMultiplier={1.15}
                      accessibilityLabel={`Số dư ${formatMoney(data.balance)}`}
                    >
                      {formatMoney(data.balance)}
                    </Txt>
                  )}
                </Pressable>
                {dayCap ? (
                  <>
                    <View style={styles.track}>
                      <View style={[styles.fill, { width: `${used * 100}%` }]} />
                    </View>
                    <Txt size={13} color={colors.trangNga}>
                      Hôm nay {formatMoney(dayCap.spent)} / trần {formatMoney(dayCap.limit)}
                    </Txt>
                  </>
                ) : null}
                {data.note ? (
                  <Txt size={14} color={colors.trangNga}>
                    {data.note}
                  </Txt>
                ) : null}
                <Button label={alert === "debt" ? "Nạp để trả nợ" : "Nạp tiền"} variant="accent" onPress={() => onAction("topUp")} />
                {alert === "debt" ? <Button label="Xem lượt này" variant="onDark" onPress={() => onAction("debtTrip")} /> : null}
                {loading ? <Glare radius={48} /> : null}
              </GlassPanel>

              <View style={styles.shortcuts}>
                {SHORTCUTS.map((item) => (
                  <Pressable key={item.action} style={styles.shortcut} onPress={() => onAction(item.action)} accessibilityRole="button">
                    <View style={styles.shortcutIcon}>
                      <Icon name={item.icon} size={26} color={colors.xanhXeBuyt} />
                    </View>
                    <Txt weight="medium" size={13} color={colors.trangNga} align="center" maxFontSizeMultiplier={1.3}>
                      {item.label}
                    </Txt>
                  </Pressable>
                ))}
              </View>

              {pass ? (
                <Pressable style={[styles.card, styles.row, styles.pass]} onPress={() => onAction("pass")} accessibilityRole="button">
                  {pass.routeRef ? <RouteBadge refCode={pass.routeRef} large /> : <Icon name="ticket" size={26} color={colors.vangDong} />}
                  <View style={styles.flex}>
                    <Txt weight="semibold" color={colors.trangNga}>
                      {pass.title}
                    </Txt>
                    <Txt size={13} color={colors.trangNga}>
                      {pass.note}
                    </Txt>
                  </View>
                  <Icon name="chev" size={20} color={colors.vangDong} />
                </Pressable>
              ) : null}

              {priority ? (
                <Pressable style={[styles.card, styles.row, styles.priority]} onPress={() => onAction("priority")} accessibilityRole="button">
                  <Icon name="shield" size={26} color={colors.xanhXeBuyt} />
                  <View style={styles.flex}>
                    <Txt weight="semibold">{priority.title}</Txt>
                    <Txt size={13} color={colors.chuPhu}>
                      {priority.note}
                    </Txt>
                  </View>
                  <Icon name="chev" size={20} color={colors.chuPhu} />
                </Pressable>
              ) : null}
            </View>

            <View style={wide ? styles.column : styles.stack}>
              {data.frequentRoutes.length > 0 ? (
                <View style={styles.card}>
                  <Txt weight="bold" size={16} style={styles.heading}>
                    Tuyến của bạn
                  </Txt>
                  {data.frequentRoutes.slice(0, 3).map((r) => (
                    <Pressable key={r.id} style={styles.item} onPress={() => onAction(`route:${r.id}`)} accessibilityRole="button">
                      <RouteBadge refCode={r.ref} large />
                      <View style={styles.flex}>
                        <Txt weight="semibold" size={14} numberOfLines={2}>
                          {r.name}
                        </Txt>
                        {r.note ? (
                          <Txt size={13} color={colors.chuPhu}>
                            {r.note}
                          </Txt>
                        ) : null}
                      </View>
                      <Icon name="chev" size={18} color={colors.chuPhu} />
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {recentTrips?.length ? (
                <View style={styles.card}>
                  <Pressable style={styles.row} onPress={() => onAction("trips")} accessibilityRole="button">
                    <Txt weight="bold" size={16} style={[styles.flex, styles.heading]}>
                      Chuyến gần đây
                    </Txt>
                    <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                      Xem tất cả
                    </Txt>
                  </Pressable>
                  {recentTrips.map((t) => (
                    <Pressable key={t.id} style={styles.item} onPress={() => onAction(`trip:${t.id}`)} accessibilityRole="button">
                      <View style={styles.flex}>
                        <Txt weight="semibold" size={14}>
                          {t.title}
                        </Txt>
                        <Txt size={13} color={colors.chuPhu}>
                          {t.note}
                        </Txt>
                      </View>
                      <Txt weight="number" size={22}>
                        {t.amount}
                      </Txt>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </View>

          {browseRoutes?.length ? (
            <View style={styles.card}>
              <Pressable style={styles.row} onPress={() => onAction("routes")} accessibilityRole="button">
                <Txt weight="bold" size={16} style={[styles.flex, styles.heading]}>
                  Các tuyến xe buýt
                </Txt>
                <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                  Xem tất cả
                </Txt>
              </Pressable>
              <View style={styles.grid}>
                {browseRoutes.map((r) => (
                  <Pressable
                    key={r.id}
                    style={[styles.item, wide ? styles.half : styles.full]}
                    onPress={() => onAction(`route:${r.id}`)}
                    accessibilityRole="button"
                  >
                    <RouteBadge refCode={r.ref} large />
                    <View style={styles.flex}>
                      <Txt weight="semibold" size={14} numberOfLines={2}>
                        {r.name}
                      </Txt>
                      <Txt size={13} color={colors.chuPhu}>
                        {r.byStops ? "Theo số trạm, tối đa " : "Giá vé "}
                        {formatMoney(r.fare)}
                      </Txt>
                    </View>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Giữ nền xanh sau thanh trạng thái khi cuộn, để chữ trắng của hệ thống vẫn đọc được */}
      <View pointerEvents="none" style={[styles.statusStrip, { height: insets.top }]} />
      <TabBar active="home" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0, backgroundColor: colors.xanhXeBuyt },
  hero: { paddingHorizontal: 18, paddingBottom: OVERLAP + 16, gap: 8 },
  bell: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  count: {
    position: "absolute",
    top: 4,
    right: 2,
    minWidth: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.vangDong,
    alignItems: "center",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 18,
    borderRadius: radii.button,
    backgroundColor: colors.trangNga,
  },
  body: { marginTop: -OVERLAP, paddingHorizontal: 14, gap: 12 },
  banner: { gap: 8 },
  stack: { gap: 12 },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: 14 },
  column: { flex: 1, gap: 12 },
  card: { padding: 14, borderRadius: radii.button, backgroundColor: FROSTED, borderWidth: 1, borderColor: colors.trangNga },
  // Đủ cao để mặt trống hiện trọn như khung H1, số dư nằm ở nửa dưới
  wallet: { justifyContent: "flex-end", gap: 10, padding: 22 },
  blank: { width: 190, height: 46, marginTop: 8, borderRadius: 12, backgroundColor: colors.trangNga, opacity: 0.2 },
  track: { height: 6, borderRadius: 3, backgroundColor: "rgba(255,253,247,0.28)" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.vangDong },
  trip: { gap: 10, padding: 20, backgroundColor: colors.xanhDongCo },
  shortcuts: { flexDirection: "row", gap: 6 },
  shortcut: { flex: 1, alignItems: "center", gap: 6 },
  shortcutIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: FROSTED, alignItems: "center", justifyContent: "center" },
  pass: { backgroundColor: colors.xanhDongCo },
  priority: { backgroundColor: badges.cho.bg },
  heading: { marginBottom: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" },
  half: { width: "48.5%" },
  full: { width: "100%" },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.duongKe,
  },
});
