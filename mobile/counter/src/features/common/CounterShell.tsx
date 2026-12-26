import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Icon, Logo, Txt } from "@ticketbus/ui-mobile";
import { useCounterApi } from "../../lib/counterApi";
import { formatTimeVn } from "../../lib/counterLogic";
import { nfcReader } from "./NfcPanel";

type NavKey = "customers" | "handover" | "concession" | "shift";

const NAV_ITEMS: Array<{
  key: NavKey;
  label: string;
  icon: "users" | "money" | "doc" | "clock";
  href: string;
}> = [
  { key: "customers", label: "Khách hàng", icon: "users", href: "/home" },
  { key: "handover", label: "Nhận bàn giao", icon: "money", href: "/handover" },
  { key: "concession", label: "Hồ sơ ưu đãi", icon: "doc", href: "/concession" },
  { key: "shift", label: "Ca của tôi", icon: "clock", href: "/close-shift" },
];

function activeNavFromPath(pathname: string): NavKey {
  if (pathname.startsWith("/handover")) return "handover";
  if (pathname.startsWith("/concession")) return "concession";
  if (pathname.startsWith("/open-shift") || pathname.startsWith("/close-shift")) return "shift";
  return "customers";
}

export function CounterShell({
  title,
  subtitle,
  children,
  footer,
  hideOfflineBanner = false,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  hideOfflineBanner?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { online, checkConnection, shift, device, resetCustomerFlow } = useCounterApi();
  const activeKey = activeNavFromPath(pathname);
  const [nfcOn, setNfcOn] = useState<boolean | null>(null);
  useEffect(() => {
    void nfcReader.isEnabled().then(setNfcOn);
  }, [pathname]);

  return (
    <View style={styles.root}>
      {/* Sidebar trái giống Figma U1–X3 */}
      <View
        style={[
          styles.sidebar,
          { paddingTop: Math.max(insets.top, 18), paddingBottom: Math.max(insets.bottom, 18) },
        ]}
      >
        <View style={styles.brandRow}>
          <Logo size={42} />
          <View style={styles.brandText}>
            <Txt weight="bold" size={18} color={colors.trangNga}>
              TicketBus
            </Txt>
            <Txt weight="bold" size={18} color={colors.trangNga}>
              Quầy
            </Txt>
          </View>
        </View>

        <View style={styles.navList}>
          {NAV_ITEMS.map((item) => {
            const active = item.key === activeKey;
            const target = item.key === "shift" && !shift ? "/open-shift" : item.href;
            return (
              <Pressable
                key={item.key}
                style={[styles.navItem, active && styles.navItemActive]}
                onPress={() => {
                  if (item.key === "customers") resetCustomerFlow();
                  router.push(target as never);
                }}
              >
                <Icon
                  name={item.icon}
                  size={20}
                  color={active ? colors.vangDong : colors.trangNga}
                />
                <Txt
                  weight={active ? "semibold" : "medium"}
                  size={15}
                  color={active ? colors.vangDong : colors.trangNga}
                >
                  {item.label}
                </Txt>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.statusBlock}>
          <Txt weight="bold" size={13} color={online ? colors.trangNga : colors.vangDong}>
            {online ? "Online" : "Mất mạng"}
          </Txt>
          <Txt
            size={12}
            color={nfcOn === false ? colors.vangDong : colors.trangNga}
            style={styles.statusDim}
          >
            {nfcOn === null ? "NFC…" : nfcOn ? "NFC đang bật" : "NFC đang tắt"}
          </Txt>
          <Txt size={12} color={colors.trangNga} style={styles.statusDim}>
            {shift
              ? `Ca ${formatTimeVn(shift.opened_at)}, ${shift.counter_location ?? device?.name ?? "quầy"}`
              : "Chưa mở ca"}
          </Txt>
        </View>
      </View>

      {/* Vùng nội dung chính; bàn phím không được che hàng nút */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <View
          style={[
            styles.main,
            { paddingTop: Math.max(insets.top, 20), paddingBottom: Math.max(insets.bottom, 18) },
          ]}
        >
          <View style={styles.header}>
            <Txt weight="bold" size={28} color={colors.muc}>
              {title}
            </Txt>
            {subtitle ? (
              <Txt size={14} color={colors.chuPhu}>
                {subtitle}
              </Txt>
            ) : null}
          </View>

          {!online && !hideOfflineBanner ? (
            <View style={styles.offlineBanner}>
              <Alert
                tone="chan"
                title="Đang mất mạng — Tạm ngừng nạp tiền và làm thẻ"
                message="Đừng nhận tiền của khách lúc này. Mọi nút dính tới tiền đã được khóa."
              />
              <Button
                variant="outline"
                label="Thử kết nối lại"
                onPress={() => void checkConnection()}
              />
            </View>
          ) : null}

          <View style={styles.body}>{children}</View>

          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", backgroundColor: colors.trangNga },
  sidebar: {
    width: 208,
    backgroundColor: colors.xanhXeBuyt,
    paddingHorizontal: 14,
    justifyContent: "space-between",
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 6,
    marginBottom: 20,
  },
  brandText: { gap: 0 },
  navList: { flex: 1, gap: 6 },
  navItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
  },
  navItemActive: {
    backgroundColor: colors.xanhDongCo,
  },
  statusBlock: { gap: 2, paddingHorizontal: 8, paddingTop: 12 },
  statusDim: { opacity: 0.8 },
  main: {
    flex: 1,
    paddingHorizontal: 28,
    justifyContent: "space-between",
    gap: 14,
  },
  header: { gap: 4 },
  offlineBanner: { gap: 8 },
  body: { flex: 1, gap: 14 },
  footer: { flexDirection: "row", gap: 12, alignItems: "center", paddingTop: 6 },
});
