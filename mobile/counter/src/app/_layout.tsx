import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import Constants from "expo-constants";
import { ForceUpdateGate, useTicketBusFonts } from "@ticketbus/ui-mobile";
import { PendingOpOverlay } from "../features/common/PendingOpOverlay";
import { CounterApiProvider, useCounterApi } from "../lib/counterApi";

SplashScreen.preventAutoHideAsync();

function CounterSessionGate() {
  const { hydrated, session } = useCounterApi();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!hydrated) return;
    if (!session && pathname !== "/" && pathname !== "/device") {
      router.replace("/");
    }
  }, [hydrated, session, pathname, router]);

  return null;
}

function CounterUpdateGate() {
  const { api, shift, money } = useCounterApi();
  const ver = Constants.expoConfig?.version ?? "0.2.0";
  return (
    <ForceUpdateGate
      app="counter"
      currentVersion={ver}
      baseUrl={api.baseUrl}
      defer={Boolean(shift) || Boolean(money)}
    />
  );
}

export default function CounterRootLayout() {
  const fontsReady = useTicketBusFonts();

  useEffect(() => {
    if (fontsReady) SplashScreen.hideAsync();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <CounterApiProvider>
        <SystemBars style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.xanhDongCo },
            // Màn nào cũng vẽ lại thanh bên giống hệt nhau: đổi tức thì để thanh đứng yên, CounterShell tự cho nội dung hiện dần
            animation: "none",
          }}
        />
        <CounterSessionGate />
        <PendingOpOverlay />
        <CounterUpdateGate />
      </CounterApiProvider>
    </SafeAreaProvider>
  );
}
