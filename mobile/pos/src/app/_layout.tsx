import React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { colors } from "@ticketbus/tokens";

export default function PosRootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.xanhDongCo },
          headerTintColor: colors.vangDong,
          headerTitleStyle: { fontWeight: "700" },
        }}
      >
        <Stack.Screen name="index" options={{ title: "TicketBus · Soát vé POS" }} />
      </Stack>
    </>
  );
}
