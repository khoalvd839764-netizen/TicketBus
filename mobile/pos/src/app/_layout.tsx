import React, { useEffect, useState } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SecureStore from "expo-secure-store";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { ScrollView, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import Constants from "expo-constants";
import { Button, ForceUpdateGate, Txt, useTicketBusFonts } from "@ticketbus/ui-mobile";
import { goRoot } from "../features/common/ui";
import { DEVICE_KIND_KEY } from "../features/exit-reader/keys";
import { ExitSignalStrip } from "../features/scan/ExitSignalStrip";
import { PosApiProvider, usePosApi } from "../lib/api";

SplashScreen.preventAutoHideAsync();

/** Mất phiên (hết hạn, máy bị thu hồi, đăng xuất) thì về đăng nhập từ bất kỳ màn nào.
 *  Riêng máy đã đăng ký làm EXIT_READER thì khóa chặt ở /exit-reader, không vào được soát vé/bán vé. */
function SessionGate() {
  const { hydrated, session } = usePosApi();
  const router = useRouter();
  const path = usePathname();
  /** undefined: chưa đọc xong. */
  const [deviceKind, setDeviceKind] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    void SecureStore.getItemAsync(DEVICE_KIND_KEY).then((v) => setDeviceKind(v));
  }, [path]);

  useEffect(() => {
    if (!hydrated || deviceKind === undefined) return;
    if (deviceKind === "EXIT_READER") {
      if (path !== "/exit-reader") router.replace("/exit-reader");
      return;
    }
    // Đang đăng nhập soát vé thì không vào được màn đầu đọc
    if (session && path === "/exit-reader") goRoot(router, "/");
    if (!session && path !== "/" && path !== "/device" && path !== "/exit-reader") goRoot(router, "/");
  }, [hydrated, session, path, router, deviceKind]);
  return null;
}

/** Ở màn khác màn quét (màn đó tự đặt dải trên khung camera) vẫn báo khách xuống; không chặn bấm. */
function ExitSignalOverlay() {
  const { exitBanner } = usePosApi();
  const path = usePathname();
  const insets = useSafeAreaInsets();
  if (!exitBanner || path === "/scan") return null;
  return (
    <View style={[styles.overlay, { top: Math.max(insets.top, 12) }]} pointerEvents="none">
      <ExitSignalStrip banner={exitBanner} fallbackStopName={null} />
    </View>
  );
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

/** POS: không khóa cập nhật giữa ca đang mở, khi còn hàng đợi chưa gửi, hoặc trên đầu đọc cửa ra. */
function PosUpdateGate() {
  const { api, shift, queue } = usePosApi();
  const path = usePathname();
  const [deviceKind, setDeviceKind] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void SecureStore.getItemAsync(DEVICE_KIND_KEY).then(setDeviceKind);
  }, [path]);
  const ver = Constants.expoConfig?.version ?? "0.2.0";
  return (
    <ForceUpdateGate
      app="pos"
      currentVersion={ver}
      baseUrl={api.baseUrl}
      // Đầu đọc cửa ra chạy không có ca; chưa đọc xong loại máy thì cũng hoãn
      defer={Boolean(shift) || queue.pending > 0 || deviceKind === undefined || deviceKind === "EXIT_READER"}
    />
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
          <ExitSignalOverlay />
          <PosUpdateGate />
        </BootGate>
      </PosApiProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  overlay: { position: "absolute", left: 14, right: 14 },
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  body: { flexGrow: 1, justifyContent: "center", gap: 16, padding: 28 },
});
