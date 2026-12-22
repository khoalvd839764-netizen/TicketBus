import React, { useEffect } from "react";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { useTicketBusFonts } from "@ticketbus/ui-mobile";

SplashScreen.preventAutoHideAsync();

export default function PosRootLayout() {
  const fontsReady = useTicketBusFonts();

  useEffect(() => {
    if (fontsReady) SplashScreen.hideAsync();
  }, [fontsReady]);

  if (!fontsReady) return null;

  return (
    <SafeAreaProvider>
      {/* Không dùng StatusBar của Expo hay React Native: chúng tắt chế độ tràn màn hình */}
      <SystemBars style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhDongCo } }} />
    </SafeAreaProvider>
  );
}
