import React from "react";
import { KeyboardAvoidingView, Pressable, StyleSheet, View } from "react-native";
import { usePathname, useRouter } from "expo-router";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { BottomBar, Icon, Txt, type BottomBarItem } from "@ticketbus/ui-mobile";
import { useStaffApi } from "../../lib/staffApi";
import { toneFor, type Tone } from "../../lib/staffLogic";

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
  if (
    pathname.startsWith("/account") ||
    pathname.startsWith("/support") ||
    pathname.startsWith("/change-password")
  )
    return "account";
  return "schedule";
}

/** Thanh dưới nền sáng của ca thu ngân (BottomBar chung chỉ có nền tối). */
function LightBar({ activeKey, onSelect }: { activeKey: string; onSelect: (key: string) => void }) {
  return (
    <View style={styles.lightBar}>
      {TAB_ITEMS.map((item) => {
        const active = item.key === activeKey;
        const color = active ? colors.xanhXeBuyt : colors.chuPhu;
        return (
          <Pressable
            key={item.key}
            style={styles.lightItem}
            onPress={() => onSelect(item.key)}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected: active }}
          >
            <Icon name={item.icon} size={24} color={color} />
            <Txt
              weight={active ? "bold" : "medium"}
              size={12}
              color={color}
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
            >
              {item.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface StaffShellProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  headerRight?: React.ReactNode | ((tone: Tone) => React.ReactNode);
  /** Phần nằm trên nền đầu trang, dưới tiêu đề (nhãn trạng thái, thẻ ca, thẻ tiền). */
  headerContent?: React.ReactNode;
  showTabs?: boolean;
  /** Không truyền thì theo vai trò của tài khoản. */
  tone?: Tone;
  children: React.ReactNode;
}

export function headerColor(tone: Tone): string {
  return tone === "light" ? colors.xanhXeBuyt : colors.trangNga;
}

export function StaffShell({
  title,
  subtitle,
  showBack = false,
  onBack,
  headerRight,
  headerContent,
  showTabs = true,
  tone: toneProp,
  children,
}: StaffShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { session } = useStaffApi();
  const tone = toneProp ?? toneFor(session?.roles ?? []);
  const fg = headerColor(tone);

  const select = (key: string) => {
    const target = TAB_ROUTES[key];
    if (target && pathname !== target) router.replace(target as never);
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.root, tone === "light" && { backgroundColor: colors.khoiNen }]}
    >
      <SystemBars style={tone === "light" ? "dark" : "light"} />
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            {showBack ? (
              <Pressable
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Quay lại"
                onPress={onBack ?? (() => router.back())}
              >
                <Icon name="back" size={24} color={fg} />
              </Pressable>
            ) : null}
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="bold" size={22} color={fg}>
                {title}
              </Txt>
              {subtitle ? (
                <Txt size={14} color={fg}>
                  {subtitle}
                </Txt>
              ) : null}
            </View>
          </View>
          {typeof headerRight === "function" ? headerRight(tone) : headerRight}
        </View>
        {headerContent}
      </View>

      <View style={styles.sheet}>{children}</View>

      {showTabs ? (
        <View
          style={{
            backgroundColor: tone === "light" ? colors.khoiNen : colors.xanhDongCo,
            paddingBottom: insets.bottom,
          }}
        >
          {tone === "light" ? (
            <LightBar activeKey={currentTab(pathname)} onSelect={select} />
          ) : (
            <BottomBar items={TAB_ITEMS} activeKey={currentTab(pathname)} onSelect={select} />
          )}
        </View>
      ) : (
        <View style={{ height: insets.bottom, backgroundColor: colors.trangNga }} />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  header: { paddingHorizontal: 18, paddingBottom: 16, gap: 12 },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10 },
  sheet: {
    flex: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    overflow: "hidden",
  },
  lightBar: { flexDirection: "row", height: 72 },
  lightItem: { flex: 1, alignItems: "center", paddingTop: 14, gap: 5 },
});
