import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { BottomBar, Icon, Txt, type BottomBarItem } from "@ticketbus/ui-mobile";

const TAB_ITEMS: BottomBarItem[] = [
  { key: "schedule", label: "Lịch", icon: "cal" },
  { key: "payroll", label: "Lương", icon: "money" },
  { key: "absences", label: "Xin nghỉ", icon: "doc" },
  { key: "account", label: "Tài khoản", icon: "user" },
];

const TAB_ROUTES: Record<string, string> = {
  schedule: "/schedule",
  payroll: "/payroll",
  absences: "/absences",
  account: "/account",
};

function currentTab(pathname: string): string {
  if (pathname.startsWith("/payroll")) return "payroll";
  if (pathname.startsWith("/absences")) return "absences";
  if (pathname.startsWith("/account") || pathname.startsWith("/support") || pathname.startsWith("/change-password"))
    return "account";
  return "schedule";
}

export function StaffShell({
  title,
  subtitle,
  showBack = false,
  headerRight,
  showTabs = true,
  children,
}: {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  headerRight?: React.ReactNode;
  showTabs?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            {showBack ? (
              <Pressable hitSlop={10} onPress={() => router.back()}>
                <Icon name="back" size={24} color={colors.trangNga} />
              </Pressable>
            ) : null}
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="bold" size={22} color={colors.trangNga}>
                {title}
              </Txt>
              {subtitle ? (
                <Txt size={13} color={colors.trangNga} style={{ opacity: 0.85 }}>
                  {subtitle}
                </Txt>
              ) : null}
            </View>
          </View>
          {headerRight}
        </View>
      </View>

      <View style={styles.sheet}>{children}</View>

      {showTabs ? (
        <View style={{ backgroundColor: colors.xanhDongCo, paddingBottom: insets.bottom }}>
          <BottomBar
            items={TAB_ITEMS}
            activeKey={currentTab(pathname)}
            onSelect={(key) => {
              const target = TAB_ROUTES[key];
              if (target && pathname !== target) router.replace(target as never);
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  header: { paddingHorizontal: 18, paddingBottom: 16 },
  headerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  headerLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  sheet: {
    flex: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    overflow: "hidden",
  },
});
