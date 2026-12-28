import React, { useCallback, useState } from "react";
import { BackHandler, StyleSheet, View } from "react-native";
import { Tabs, useFocusEffect, usePathname, useRouter } from "expo-router";
import { SystemBars } from "react-native-edge-to-edge";
import { colors } from "@ticketbus/tokens";
import { BottomBar, TAB_TRANSITION, useReduceMotion, WingBar, type BottomBarItem } from "@ticketbus/ui-mobile";
import { usePassengerApi } from "../../lib/api";

export const unstable_settings = {
  initialRouteName: "home",
};

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>>[0];

const TAB_ITEMS: BottomBarItem[] = [
  { key: "home", label: "Trang chủ", icon: "home" },
  { key: "routes", label: "Tuyến", icon: "pin" },
  { key: "qr", label: "Mã QR", icon: "qr", raised: true },
  { key: "history", label: "Lịch sử", icon: "clock" },
  { key: "account", label: "Tài khoản", icon: "user" },
];

const GUEST_ITEMS: BottomBarItem[] = [
  { key: "routes", label: "Tuyến", icon: "pin" },
  { key: "login", label: "Đăng nhập", icon: "user" },
];

const KEY_TO_ROUTE: Record<string, string> = {
  home: "home",
  routes: "routes/index",
  history: "trips/index",
  account: "account",
};

const ROUTE_TO_KEY: Record<string, string> = {
  home: "home",
  "routes/index": "routes",
  "trips/index": "history",
  account: "account",
};

function PassengerTabBar({
  state,
  navigation,
  insets,
  signedIn,
  showSystemBars,
}: TabBarProps & { signedIn: boolean; showSystemBars: boolean }) {
  const router = useRouter();
  const activeRouteName = state.routes[state.index]?.name ?? (signedIn ? "home" : "routes/index");
  const activeKey = ROUTE_TO_KEY[activeRouteName] ?? (signedIn ? "home" : "routes");
  const isRoutes = activeRouteName === "routes/index";

  const onSelect = (key: string) => {
    if (key === "qr") {
      router.push("/qr");
      return;
    }
    const routeName = KEY_TO_ROUTE[key];
    if (!routeName) return;
    const target = state.routes.find((r) => r.name === routeName);
    if (!target) return;
    const isFocused = state.routes[state.index]?.key === target.key;
    const event = navigation.emit({
      type: "tabPress",
      target: target.key,
      canPreventDefault: true,
    });
    if (!isFocused && !event.defaultPrevented) {
      navigation.navigate(target.name, target.params);
    }
  };

  const onGuestSelect = (key: string) => {
    if (key !== "login") return;
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };

  return (
    <>
      {showSystemBars ? (
        <SystemBars style={isRoutes ? { statusBar: "dark", navigationBar: "dark" } : "light"} />
      ) : null}
      <View style={styles.tabBar} pointerEvents="box-none">
        {signedIn ? (
          <WingBar items={TAB_ITEMS} activeKey={activeKey} onSelect={onSelect} bottomInset={insets.bottom} />
        ) : (
          <BottomBar items={GUEST_ITEMS} activeKey="routes" onSelect={onGuestSelect} bottomInset={insets.bottom} />
        )}
      </View>
    </>
  );
}

/** Nhóm tab chính: giữ màn và thanh dưới đứng yên, các màn sâu nằm ngoài nhóm trong Stack gốc. */
export default function TabsLayout() {
  const { hydrated, session } = usePassengerApi();
  const pathname = usePathname();
  const router = useRouter();
  const reduce = useReduceMotion();
  const [focused, setFocused] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (!session) {
          if (router.canGoBack()) router.back();
          else router.replace("/");
          return true;
        }
        return false;
      });
      return () => {
        setFocused(false);
        sub.remove();
      };
    }, [session, router]),
  );

  // Chưa xác định phiên hoặc mất phiên ở tab riêng tư: không vẽ dữ liệu cũ trong lúc SessionGuard chuyển về G1
  if (!hydrated || (!session && !pathname.startsWith("/routes"))) {
    return null;
  }

  const animate = reduce === false;

  return (
    // Lúc màn cũ tan, màn mới chưa hiện: nền phía sau cùng màu app để không lóe
    <View style={styles.root}>
      <Tabs
        key={session?.user_id ?? "guest"}
        initialRouteName={session ? "home" : "routes/index"}
        backBehavior="initialRoute"
        detachInactiveScreens={false}
        tabBar={(props) => <PassengerTabBar {...props} signedIn={Boolean(session)} showSystemBars={focused} />}
        screenOptions={{
          headerShown: false,
          lazy: true,
          freezeOnBlur: true,
          ...(animate ? TAB_TRANSITION : { animation: "none" as const }),
          sceneStyle: { backgroundColor: colors.xanhXeBuyt },
        }}
      >
        <Tabs.Screen name="home" redirect={!session} />
        <Tabs.Screen
          name="routes/index"
          options={{ sceneStyle: { backgroundColor: colors.trangNga } }}
        />
        <Tabs.Screen name="trips/index" redirect={!session} />
        <Tabs.Screen name="account" redirect={!session} />
      </Tabs>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  tabBar: { position: "absolute", left: 0, right: 0, bottom: 0 },
});
