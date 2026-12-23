import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { useTicketBusFonts } from "@ticketbus/ui-mobile";
import { PassengerApiProvider, usePassengerApi } from "../lib/api";
import { ExitSync } from "../lib/ExitSync";

SplashScreen.preventAutoHideAsync();

const PUBLIC_PATHS = ["/", "/otp"];

/** Mất phiên (đăng xuất, bị thu hồi) thì bỏ cả chồng màn và về G1. */
function SessionGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const { hydrated, session } = usePassengerApi();
  const locked = hydrated && !session && !PUBLIC_PATHS.includes(pathname) && !pathname.startsWith("/dev") && !pathname.startsWith("/routes");

  useEffect(() => {
    if (!locked) return;
    if (router.canDismiss()) router.dismissAll();
    router.replace("/");
  }, [locked, router]);

  return null;
}

export default function RootLayout() {
  const fontsReady = useTicketBusFonts();

  useEffect(() => {
    if (fontsReady) SplashScreen.hideAsync();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <PassengerApiProvider>
        <SystemBars style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhDongCo } }} />
        <SessionGuard />
        <ExitSync />
      </PassengerApiProvider>
    </SafeAreaProvider>
  );
}
