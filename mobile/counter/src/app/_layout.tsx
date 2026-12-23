import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { useTicketBusFonts } from "@ticketbus/ui-mobile";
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
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.trangNga } }} />
        <CounterSessionGate />
        <PendingOpOverlay />
      </CounterApiProvider>
    </SafeAreaProvider>
  );
}
