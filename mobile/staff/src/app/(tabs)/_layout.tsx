import React, { useCallback, useEffect, useState } from "react";
import { Keyboard, StyleSheet, View } from "react-native";
import { Tabs } from "expo-router";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Backdrop, GlassTabBar, TAB_TRANSITION, useReduceMotion } from "@ticketbus/ui-mobile";
import {
  STAFF_TAB_ITEMS,
  StaffTabsChromeProvider,
  type StaffTabChromeState,
} from "../../features/common/StaffShell";
import { useStaffApi } from "../../lib/staffApi";
import { toneFor } from "../../lib/staffLogic";

type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>["tabBar"]>>[0];

/** Nhóm 4 tab chính App Nhân viên: giữ Backdrop, SystemBars và GlassTabBar đứng yên khi đổi tab. */
export default function StaffTabsLayout() {
  const { session } = useStaffApi();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [chrome, setChrome] = useState<StaffTabChromeState>(() => ({
    tone: toneFor(session?.roles ?? []),
    drum: false,
    showTabs: true,
  }));

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const reportChrome = useCallback((next: StaffTabChromeState) => {
    setChrome((prev) =>
      prev.tone === next.tone && prev.drum === next.drum && prev.showTabs === next.showTabs
        ? prev
        : next,
    );
  }, []);

  const renderTabBar = useCallback(
    ({ state, navigation }: TabBarProps) => {
      if (!chrome.showTabs || keyboardOpen) return null;
      const activeKey = state.routes[state.index]?.name ?? "schedule";
      return (
        <View pointerEvents="box-none" style={styles.tabBarLayer}>
          <GlassTabBar
            items={STAFF_TAB_ITEMS}
            activeKey={activeKey}
            bottomInset={insets.bottom}
            tone={chrome.tone}
            onSelect={(key) => {
              const target = state.routes.find((r) => r.name === key);
              if (!target || target.name === activeKey) return;
              const event = navigation.emit({
                type: "tabPress",
                target: target.key,
                canPreventDefault: true,
              });
              if (!event.defaultPrevented) {
                navigation.navigate(target.name);
              }
            }}
          />
        </View>
      );
    },
    [chrome.showTabs, chrome.tone, insets.bottom, keyboardOpen],
  );

  const sceneBg = chrome.tone === "light" ? colors.khoiNen : colors.xanhXeBuyt;

  return (
    <View style={[styles.root, { backgroundColor: sceneBg }]}>
      <SystemBars style={chrome.tone === "light" ? "dark" : "light"} />
      {chrome.tone === "dark" ? <Backdrop drum={chrome.drum} /> : null}
      <StaffTabsChromeProvider value={reportChrome}>
        <Tabs
          key={session?.id ?? "guest"}
          initialRouteName="schedule"
          backBehavior="initialRoute"
          tabBar={renderTabBar}
          screenOptions={{
            headerShown: false,
            lazy: true,
            freezeOnBlur: false,
            ...(reduce === true ? { animation: "none" as const } : TAB_TRANSITION),
            sceneStyle: styles.scene,
          }}
        >
          <Tabs.Screen name="schedule" />
          <Tabs.Screen name="payroll" />
          <Tabs.Screen name="absences" />
          <Tabs.Screen name="account" />
        </Tabs>
      </StaffTabsChromeProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scene: { backgroundColor: "transparent" },
  tabBarLayer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
  },
});
