import React, { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PassengerProfile } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { BOTTOM_BAR_HEIGHT, BOTTOM_BAR_OVERHANG, Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { Backdrop, Header, IconBox, TabBar } from "../features/common/ui";
import { usePassengerApi, useSingleAction } from "../lib/api";

const ITEMS: Array<{ label: string; icon: IconName; path: "/cards" | "/children" | "/concession" | "/notifications" | "/help" }> = [
  { label: "Thẻ NFC", icon: "nfc", path: "/cards" },
  { label: "Vé cho con", icon: "kid", path: "/children" },
  { label: "Ưu đãi HSSV", icon: "ticket", path: "/concession" },
  { label: "Thông báo", icon: "bell", path: "/notifications" },
  { label: "Trợ giúp", icon: "ques", path: "/help" },
];

function Row({ label, icon, onPress }: { label: string; icon: IconName; onPress: () => void }) {
  return (
    <Pressable style={styles.row} onPress={onPress} accessibilityRole="button">
      <IconBox name={icon} />
      <Txt weight="semibold" style={styles.label}>
        {label}
      </Txt>
      <Icon name="chev" size={18} color={colors.chuPhu} />
    </Pressable>
  );
}

/** N1 · Tài khoản và đăng xuất. */
export default function AccountRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, session, signOut } = usePassengerApi();
  const [profile, setProfile] = useState<PassengerProfile | null>(null);

  useEffect(() => {
    if (!session) return;
    // Lỗi mạng thì dùng tên và số đã lưu trong phiên
    api.getPassengerMe().then(setProfile, () => undefined);
  }, [api, session]);

  const { run: logout, busy } = useSingleAction(signOut);

  if (!session) return null;

  const askLogout = () =>
    Alert.alert("Đăng xuất?", "Bạn sẽ cần mã xác nhận để đăng nhập lại.", [
      { text: "Hủy", style: "cancel" },
      { text: "Đăng xuất", style: "destructive", onPress: () => void logout() },
    ]);

  const name = profile?.full_name || session.full_name || "Hành khách";
  const phone = profile?.phone_masked || session.phone_masked;
  const identity = profile ? `, ${profile.ekyc_verified ? "đã" : "chưa"} xác thực danh tính` : "";

  return (
    <View style={styles.screen}>
      <Backdrop />
      <SystemBars style="light" />
      <ScrollView contentContainerStyle={styles.grow} bounces={false}>
        <Header title="Tài khoản" />
        <View style={styles.who}>
          <View style={styles.avatar}>
            <Icon name="user" size={28} color={colors.vangDong} />
          </View>
          <View style={styles.label}>
            <Txt weight="bold" size={20} color={colors.trangNga}>
              {name}
            </Txt>
            <Txt size={13} color={colors.trangNga}>
              {phone}
              {identity}
            </Txt>
          </View>
        </View>
        <View style={[styles.sheet, { paddingBottom: BOTTOM_BAR_HEIGHT + BOTTOM_BAR_OVERHANG + insets.bottom + 12 }]}>
          {ITEMS.map((item) => (
            <Row key={item.label} label={item.label} icon={item.icon} onPress={() => router.push(item.path)} />
          ))}
          <Row label={busy ? "Đang đăng xuất…" : "Đăng xuất"} icon="out" onPress={askLogout} />
        </View>
      </ScrollView>
      <TabBar active="account" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  grow: { flexGrow: 1 },
  who: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 22, paddingBottom: 20 },
  avatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.xanhDongCo, alignItems: "center", justifyContent: "center" },
  label: { flex: 1 },
  sheet: {
    flexGrow: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    paddingHorizontal: 22,
    paddingTop: 22,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 66,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
});
