import React, { useCallback, useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import Constants from "expo-constants";
import { ForceUpdateGate, useTicketBusFonts } from "@ticketbus/ui-mobile";
import { PassengerApiProvider, usePassengerApi } from "../lib/api";
import { Opening } from "../features/common/Opening";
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

function OpeningGate() {
  const { hydrated, session } = usePassengerApi();
  const hideSplash = useCallback(() => void SplashScreen.hideAsync(), []);
  return <Opening ready={hydrated} signedIn={Boolean(session)} onShown={hideSplash} />;
}

function UpdateGate() {
  const { api } = usePassengerApi();
  const ver = Constants.expoConfig?.version ?? "0.2.0";
  return <ForceUpdateGate app="passenger" currentVersion={ver} baseUrl={api.baseUrl} />;
}

export default function RootLayout() {
  const fontsReady = useTicketBusFonts();

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <PassengerApiProvider>
        <SystemBars style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhDongCo } }} />
        <SessionGuard />
        <ExitSync />
        <OpeningGate />
        <UpdateGate />
      </PassengerApiProvider>
    </SafeAreaProvider>
  );
}
