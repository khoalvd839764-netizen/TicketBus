import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ScrollView, StyleSheet } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Button, Txt, useTicketBusFonts } from "@ticketbus/ui-mobile";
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

/** Không mở được dữ liệu trên máy thì dừng ở đây, không chạy tiếp bằng kho khác. */
function BootGate({ children }: { children: React.ReactNode }) {
  const { bootError, retryBoot } = usePosApi();
  if (!bootError) return <>{children}</>;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body}>
      <Txt weight="bold" size={24} color={colors.trangNga} align="center">
        Chưa mở được ứng dụng
      </Txt>
      <Txt color={colors.trangNga} align="center">
        {bootError}
      </Txt>
      <Button variant="accent" label="Thử lại" onPress={() => void retryBoot()} />
    </ScrollView>
  );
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
        <BootGate>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhDongCo } }}>
            <Stack.Screen name="menu" options={{ presentation: "transparentModal", animation: "fade", contentStyle: { backgroundColor: "transparent" } }} />
          </Stack>
          <SessionGate />
        </BootGate>
      </PosApiProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  body: { flexGrow: 1, justifyContent: "center", gap: 16, padding: 28 },
});
