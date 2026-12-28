import React from "react";
import { Alert as Dialog, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, Icon, Txt, type IconName } from "@ticketbus/ui-mobile";
import { useLayout } from "../features/common/layout";
import { Background } from "../features/common/ui";
import { usePosApi } from "../lib/api";
import { formatTime } from "../lib/format";

function Item({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable style={styles.item} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.iconBox}>
        <Icon name={icon} size={22} color={colors.vangDong} />
      </View>
      <Txt weight="semibold" size={17} color={colors.trangNga} style={styles.flex}>
        {label}
      </Txt>
      <Icon name="chev" size={18} color={colors.trangNga} />
    </Pressable>
  );
}

/** B4: menu ca, trượt trên màn quét. */
export default function MenuRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tablet } = useLayout();
  const { session, shift, queue, setEndAsk, signOut } = usePosApi();
  if (!session || !shift) return null;
  const a = shift.assignment;

  const ask = (next: "trip" | "close") => {
    setEndAsk(next);
    router.back();
  };
  const confirmSignOut = () =>
    Dialog.alert(
      "Đăng xuất khi ca đang mở?",
      `Ca vẫn mở trên hệ thống, phải đăng nhập lại đúng tài khoản này để kết ca.${
        queue.pending ? ` Còn ${queue.pending} lượt chưa gửi, được giữ trên máy.` : ""
      }`,
      [
        { text: "Ở lại", style: "cancel" },
        { text: "Đăng xuất", style: "destructive", onPress: () => void signOut() },
      ],
    );

  return (
    <View style={styles.screen}>
      <View style={[styles.drawer, tablet && styles.drawerTablet]}>
        <Background />
        <ScrollView contentContainerStyle={[styles.body, { paddingTop: insets.top + 10 }]}>
          <Txt weight="bold" size={24} color={colors.trangNga}>
            {session.full_name ?? session.phone_masked}
          </Txt>
          <Txt size={14} color={colors.trangNga}>
            Ca {formatTime(a.start_at)} đến {formatTime(a.end_at)}, xe {a.vehicle_plate}
          </Txt>
          <View style={styles.items}>
            <Item icon="cal" label="Lịch trình chuyến" onPress={() => router.replace("/schedule")} />
            <Item icon="pin" label="Sơ đồ lộ trình" onPress={() => router.replace("/stops")} />
            <Item icon="swap" label={`Đồng bộ (${queue.pending} chờ gửi)`} onPress={() => router.replace("/sync")} />
            <Item icon="out" label="Đăng xuất" onPress={confirmSignOut} />
          </View>
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + 16 }]}>
          <Button variant="onDark" label="Kết thúc chuyến" onPress={() => ask("trip")} />
          <Button variant="accent" label="Kết ca" onPress={() => ask("close")} />
        </View>
      </View>
      <Pressable
        style={[styles.dim, tablet && styles.flex]}
        onPress={() => router.back()}
        accessibilityRole="button"
        accessibilityLabel="Đóng menu"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, flexDirection: "row" },
  drawer: { flex: 1 },
  drawerTablet: { flex: 0, width: 420 },
  dim: { width: 56, backgroundColor: "rgba(6,40,28,0.75)" },
  flex: { flex: 1 },
  body: { flexGrow: 1, paddingHorizontal: 20, gap: 4 },
  items: { gap: 12, marginTop: 24, marginBottom: 12 },
  item: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 52 },
  iconBox: { width: 42, height: 42, borderRadius: 14, backgroundColor: "rgba(255,253,247,0.12)", alignItems: "center", justifyContent: "center" },
  footer: { paddingHorizontal: 20, paddingTop: 12, gap: 10 },
});
