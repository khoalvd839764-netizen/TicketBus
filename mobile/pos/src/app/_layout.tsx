import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { useTicketBusFonts } from "@ticketbus/ui-mobile";
import { goRoot } from "../features/common/ui";
import { PosApiProvider, usePosApi } from "../lib/api";

SplashScreen.preventAutoHideAsync();

/** Mất phiên (hết hạn, máy bị thu hồi, đăng xuất) thì về đăng nhập từ bất kỳ màn nào. */
function SessionGate() {
  const { hydrated, session } = usePosApi();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (hydrated && !session && path !== "/" && path !== "/device") goRoot(router, "/");
  }, [hydrated, session, path, router]);
  return null;
}

export default function PosRootLayout() {
  const fontsReady = useTicketBusFonts();

  useEffect(() => {
    if (fontsReady) SplashScreen.hideAsync();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <PosApiProvider>
        <SystemBars style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhDongCo } }}>
          <Stack.Screen name="menu" options={{ presentation: "transparentModal", animation: "fade", contentStyle: { backgroundColor: "transparent" } }} />
        </Stack>
        <SessionGate />
      </PosApiProvider>
    </SafeAreaProvider>
  );
}
