import React, { useEffect } from "react";
import { Stack, usePathname, useRouter } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { SystemBars } from "react-native-edge-to-edge";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import Constants from "expo-constants";
import { ForceUpdateGate, useTicketBusFonts } from "@ticketbus/ui-mobile";
import { StaffApiProvider, useStaffApi } from "../lib/staffApi";

SplashScreen.preventAutoHideAsync();

function StaffSessionGate() {
  const { hydrated, session, unitConfirmed } = useStaffApi();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (!hydrated) return;
    if (!session) {
      // Đổi mật khẩu (Quên mật khẩu) dùng được khi chưa đăng nhập
      if (pathname !== "/" && pathname !== "/change-password") {
        // Bỏ cả các màn còn nằm dưới ngăn xếp để không quay lại xem dữ liệu của người trước
        if (router.canDismiss()) router.dismissAll();
        router.replace("/");
      }
      return;
    }
    if (unitConfirmed === false && pathname !== "/confirm-unit" && pathname !== "/change-password") {
      router.replace("/confirm-unit");
    }
  }, [hydrated, session, unitConfirmed, pathname, router]);

  return null;
}

function StaffUpdateGate() {
  const { api } = useStaffApi();
  const ver = Constants.expoConfig?.version ?? "0.2.0";
  return <ForceUpdateGate app="staff" currentVersion={ver} baseUrl={api.baseUrl} />;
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
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.xanhXeBuyt } }}>
          {/* Đổi tab thì hiện dần, chỉ màn mở sâu mới trượt */}
          {["schedule", "payroll", "absences", "account"].map((name) => (
            <Stack.Screen key={name} name={name} options={{ animation: "fade" }} />
          ))}
        </Stack>
        <StaffSessionGate />
        <StaffUpdateGate />
      </StaffApiProvider>
    </SafeAreaProvider>
  );
}
