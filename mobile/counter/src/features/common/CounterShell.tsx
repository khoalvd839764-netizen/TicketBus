import React, { useEffect, useRef, useState } from "react";
import { Alert as NativeAlert, Animated, Easing, KeyboardAvoidingView, Pressable, StyleSheet, ToastAndroid, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import {
  Alert,
  Backdrop,
  Button,
  GlassSideNav,
  Icon,
  Logo,
  Txt,
  useReduceMotion,
  type GlassSideNavItem,
} from "@ticketbus/ui-mobile";
import { useCounterApi } from "../../lib/counterApi";
import { formatDeviceName, formatTimeVn } from "../../lib/counterLogic";
import { nfcReader } from "./NfcPanel";

type NavKey = "customers" | "handover" | "concession" | "shift";

const NAV_ITEMS: Array<GlassSideNavItem & { key: NavKey; href: string }> = [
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

/** Màn mới hiện ngay tình trạng NFC đã biết, khỏi nháy "NFC…". */
let lastNfcOn: boolean | null = null;

const EDGE_GAP = 14;
const SIDEBAR_WIDTH = 216;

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
  const { online, checkConnection, session, shift, device, money, signOut, resetCustomerFlow } =
    useCounterApi();
  const activeKey = activeNavFromPath(pathname);
  const [nfcOn, setNfcOn] = useState(lastNfcOn);
  const [loggingOut, setLoggingOut] = useState(false);

  const reduce = useReduceMotion();
  const enter = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce === null) return undefined;
    if (reduce) {
      enter.setValue(1);
      return undefined;
    }
    const anim = Animated.timing(enter, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [enter, reduce]);

  useEffect(() => {
    void nfcReader.isEnabled().then((on) => {
      lastNfcOn = on;
      setNfcOn(on);
    });
  }, [pathname]);

  const handleSelectNav = (key: string) => {
    const item = NAV_ITEMS.find((it) => it.key === key);
    if (!item) return;
    if (!shift && item.key !== "shift") {
      ToastAndroid.show("Mở ca trước đã", ToastAndroid.SHORT);
      return;
    }
    if (item.key === "customers") {
      resetCustomerFlow();
      if (pathname !== "/home") router.replace("/home" as never);
      return;
    }
    const target = item.key === "shift" && !shift ? "/open-shift" : item.href;
    if (pathname === target) return;
    router.replace(target as never);
  };

  const confirmLogout = () => {
    if (loggingOut) return;
    if (money) {
      NativeAlert.alert(
        "Chưa đăng xuất được",
        "Đang có thao tác tiền chờ xác minh với server. Hoàn tất kiểm tra trước khi đăng xuất.",
      );
      return;
    }
    const message = shift
      ? "Ca của bạn vẫn đang mở. Sau khi đăng xuất, bạn phải đăng nhập lại đúng tài khoản này để kết ca."
      : "Bạn có chắc muốn đăng xuất khỏi máy quầy này?";
    NativeAlert.alert("Đăng xuất", message, [
      { text: "Hủy", style: "cancel" },
      {
        text: "Đăng xuất",
        style: "destructive",
        onPress: () => {
          setLoggingOut(true);
          void signOut()
            .then((ok) => {
              if (ok) router.replace("/");
              else {
                NativeAlert.alert(
                  "Chưa đăng xuất được",
                  "Còn giao dịch chưa rõ kết quả, chưa đăng xuất được.",
                );
              }
            })
            .finally(() => setLoggingOut(false));
        },
      },
    ]);
  };

  const cashierName = session?.full_name || session?.username || "Thu ngân";
  const topSpace = Math.max(insets.top, EDGE_GAP);
  const bottomSpace = Math.max(insets.bottom, EDGE_GAP);
  const leftSpace = Math.max(insets.left, EDGE_GAP);
  const rightSpace = Math.max(insets.right, EDGE_GAP);

  return (
    <View style={styles.root}>
      <SystemBars style="light" />
      <Backdrop drum={false} />

      {/* Thanh điều hướng bên dạng kính tối tráng gương */}
      <View
        style={[
          styles.sidebarWrap,
          { marginTop: topSpace, marginBottom: bottomSpace, marginLeft: leftSpace },
        ]}
      >
        <GlassSideNav
          items={NAV_ITEMS}
          activeKey={activeKey}
          onSelect={handleSelectNav}
          header={
            <View style={styles.brandRow}>
              <Logo size={42} />
              <View style={styles.brandText}>
                <Txt weight="bold" size={17} color={colors.trangNga} maxFontSizeMultiplier={1.2}>
                  TicketBus
                </Txt>
                <Txt weight="bold" size={17} color={colors.vangDong} maxFontSizeMultiplier={1.2}>
                  Quầy
                </Txt>
              </View>
            </View>
          }
          footer={
            <View style={styles.statusBlock}>
              <View style={styles.statusRow}>
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: online ? "#4ADE80" : colors.vangDong },
                  ]}
                />
                <Txt
                  weight="bold"
                  size={13}
                  color={online ? colors.trangNga : colors.vangDong}
                  maxFontSizeMultiplier={1.3}
                >
                  {online ? "Có mạng" : "Mất mạng"}
                </Txt>
              </View>
              <Txt
                size={12}
                color={nfcOn === false ? colors.vangDong : colors.trangNga}
                style={styles.statusDim}
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
              >
                {nfcOn === null ? "NFC…" : nfcOn ? "NFC đang bật" : "NFC đang tắt"}
              </Txt>
              <Txt
                size={12}
                color={colors.trangNga}
                style={styles.statusDim}
                numberOfLines={2}
                maxFontSizeMultiplier={1.3}
              >
                {shift
                  ? `Ca ${formatTimeVn(shift.opened_at)}, ${shift.counter_location ?? formatDeviceName(device?.name)}`
                  : "Chưa mở ca"}
              </Txt>
              <Txt
                weight="semibold"
                size={13}
                color={colors.trangNga}
                numberOfLines={1}
                style={styles.cashierName}
                maxFontSizeMultiplier={1.3}
              >
                {cashierName}
              </Txt>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Đăng xuất"
                accessibilityState={{ disabled: loggingOut }}
                disabled={loggingOut}
                onPress={confirmLogout}
                style={({ pressed }) => [styles.logoutBtn, pressed && styles.logoutPressed]}
              >
                <Icon name="out" size={18} color={colors.trangNga} />
                <Txt
                  weight="semibold"
                  size={13}
                  color={colors.trangNga}
                  maxFontSizeMultiplier={1.3}
                >
                  Đăng xuất
                </Txt>
              </Pressable>
            </View>
          }
        />
      </View>

      {/* Tấm nội dung chính bo góc 32 trên nền Backdrop; bàn phím không che hàng nút */}
      <KeyboardAvoidingView behavior="padding" style={styles.mainKav}>
        <View
          style={[
            styles.mainSheet,
            { marginTop: topSpace, marginBottom: bottomSpace, marginRight: rightSpace },
          ]}
        >
          <Animated.View
            style={[
              styles.content,
              { opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] },
            ]}
          >
            <View style={styles.header}>
              <Txt weight="bold" size={26} color={colors.muc} leading={1.25}>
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
          </Animated.View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", backgroundColor: colors.xanhDongCo },
  sidebarWrap: {
    width: SIDEBAR_WIDTH,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 4,
  },
  brandText: { gap: 0 },
  statusBlock: { gap: 4, paddingHorizontal: 4 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  statusDot: { width: 8, height: 8, borderRadius: 4 },
  statusDim: { opacity: 0.84 },
  cashierName: { marginTop: 4 },
  logoutBtn: {
    marginTop: 8,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 14,
    backgroundColor: "rgba(255,253,247,0.1)",
    borderWidth: 1,
    borderColor: "rgba(255,253,247,0.2)",
  },
  logoutPressed: { opacity: 0.72 },
  mainKav: { flex: 1 },
  mainSheet: {
    flex: 1,
    backgroundColor: colors.trangNga,
    borderRadius: 32,
    marginLeft: EDGE_GAP,
    paddingHorizontal: 24,
    paddingVertical: 20,
    overflow: "hidden",
  },
  content: { flex: 1, justifyContent: "space-between", gap: 14 },
  header: { gap: 4 },
  offlineBanner: { gap: 8 },
  body: { flex: 1, gap: 14 },
  footer: { flexDirection: "row", gap: 12, alignItems: "center", paddingTop: 6 },
});
