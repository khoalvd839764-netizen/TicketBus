import React from "react";
import { Redirect, Stack } from "expo-router";
import { colors } from "@ticketbus/tokens";

/** Màn thử cho người phát triển, không vào được ở bản phát hành. */
export default function DevLayout() {
  if (!__DEV__) return <Redirect href="/" />;
  return (
    <Stack
      screenOptions={{ headerStyle: { backgroundColor: colors.xanhXeBuyt }, headerTintColor: colors.trangNga }}
    >
      <Stack.Screen name="components" options={{ title: "Bộ component" }} />
      <Stack.Screen name="keystore" options={{ title: "Thử Keystore" }} />
    </Stack>
  );
}
