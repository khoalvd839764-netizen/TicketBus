import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import { roleLabel } from "../lib/staffLogic";

/** TA1/TA5/TA9: Tài khoản nhân viên. */
export default function AccountScreen() {
  const router = useRouter();
  const { session, shifts, signOut } = useStaffApi();

  const latest = shifts[0];
  const sub = latest
    ? `${roleLabel(latest.role, latest.duty)}${session?.company_name ? `, ${session.company_name}` : ""}`
    : session?.company_name || "Nhân viên";

  const rows: Array<{ label: string; icon: IconName; onPress: () => void }> = [
    { label: "Báo lỗi", icon: "phone", onPress: () => router.push("/support") },
    { label: "Thông báo", icon: "bell", onPress: () => router.push("/notifications") },
    { label: "Đổi mật khẩu", icon: "lock", onPress: () => router.push("/change-password") },
    {
      label: "Đăng xuất",
      icon: "out",
      onPress: async () => {
        await signOut();
        router.replace("/");
      },
    },
  ];

  return (
    <StaffShell title={session?.full_name || "Tài khoản"} subtitle={sub}>
      <ScrollView contentContainerStyle={styles.body}>
        {rows.map((r) => (
          <Pressable key={r.label} style={styles.row} onPress={r.onPress}>
            <View style={styles.iconBox}>
              <Icon name={r.icon} size={20} color={colors.xanhXeBuyt} />
            </View>
            <Txt weight="semibold" size={16} color={colors.muc} style={{ flex: 1 }}>
              {r.label}
            </Txt>
            <Icon name="chev" size={18} color={colors.chuPhu} />
          </Pressable>
        ))}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 10 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
  },
});
