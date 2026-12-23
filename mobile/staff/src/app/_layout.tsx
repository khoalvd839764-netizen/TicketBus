import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { useTicketBusFonts } from "@ticketbus/ui-mobile";
import { StaffApiProvider, useStaffApi } from "../lib/staffApi";

SplashScreen.preventAutoHideAsync();

function StaffSessionGate() {
  const { hydrated, session, unitConfirmed } = useStaffApi();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!hydrated) return;
    if (!session) {
      if (pathname !== "/" && pathname !== "/change-password") router.replace("/");
      return;
    }
    if (!unitConfirmed && pathname !== "/confirm-unit") {
      router.replace("/confirm-unit");
    }
  }, [hydrated, session, unitConfirmed, pathname, router]);

  return null;
}

export default function StaffRootLayout() {
  const fontsReady = useTicketBusFonts();

  useEffect(() => {
    if (fontsReady) SplashScreen.hideAsync();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      <StaffApiProvider>
        <SystemBars style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhXeBuyt } }} />
        <StaffSessionGate />
      </StaffApiProvider>
    </SafeAreaProvider>
  );
}
