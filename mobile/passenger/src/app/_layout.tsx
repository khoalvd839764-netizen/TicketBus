import React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { colors } from "@ticketbus/tokens";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.xanhXeBuyt },
          headerTintColor: colors.trangNga,
          headerTitleStyle: { fontWeight: "700" },
        }}
      >
        <Stack.Screen name="index" options={{ title: "TicketBus · Hành khách" }} />
        <Stack.Screen name="keystore" options={{ title: "Thử nghiệm Keystore" }} />
      </Stack>
    </>
  );
}
