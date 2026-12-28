import React, { useState } from "react";
import { useRouter } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, space } from "@ticketbus/tokens";
import {
  Alert,
  BottomBar,
  Button,
  GlassPanel,
  Icon,
  RouteBadge,
  SessionCard,
  StatusBadge,
  TextInput,
  Txt,
  WingBar,
  iconNames,
} from "@ticketbus/ui-mobile";

export default function ComponentGallery() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState("Nội dung");
  const [wingTab, setWingTab] = useState("home");
  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}>
      <Txt weight="bold" size={22}>
        Đặng Ắp Ế Ổ Ụ quẹt vé
      </Txt>
      <View style={styles.stack}>
        <Button label="Chính" />
        <Button label="Nhấn" variant="accent" />
        <Button label="Viền" variant="outline" />
        <Button label="Nhẹ" variant="soft" />
        <Button label="Nguy hiểm" variant="danger" />
        <Button label="Khóa" disabled />
        <Button label="Trên nền tối" variant="onDark" />
        <Button label="Nút trong bảng" compact />
      </View>
      <View style={styles.row}>
        {["08", "150", "19", "53", "01"].map((ref) => (
          <RouteBadge key={ref} refCode={ref} />
        ))}
      </View>
      <View style={styles.row}>
        <StatusBadge label="Tốt" tone="tot" />
        <StatusBadge label="Chờ" tone="cho" />
        <StatusBadge label="Xấu" tone="xau" />
        <StatusBadge label="Trung tính" />
      </View>
      <TextInput label="Nhãn" value={text} onChangeText={setText} />
      <TextInput label="Có lỗi" value="09" error="Số điện thoại gồm 10 chữ số." />
      <Alert title="Chưa đủ đi tuyến 150" />
      <Alert title="Đang nợ 6.000đ, chưa đi xe được" tone="chan" />
      <SessionCard userName="Trần Văn B" unitLine="Nhân viên xe, Đơn vị vận tải A" deviceName="Máy POS-014" />
      <GlassPanel>
        <Txt color={colors.trangNga}>Mặt kính</Txt>
      </GlassPanel>
      <View style={styles.row}>
        {iconNames.map((name) => (
          <Icon key={name} name={name} />
        ))}
      </View>
      <View style={styles.bar}>
        <BottomBar
          activeKey="cal"
          onSelect={() => {}}
          items={[
            { key: "cal", label: "Lịch", icon: "cal" },
            { key: "pay", label: "Lương", icon: "money" },
            { key: "off", label: "Xin nghỉ", icon: "doc" },
            { key: "me", label: "Tài khoản", icon: "user" },
          ]}
        />
      </View>
      <View style={styles.bar}>
        <WingBar
          activeKey={wingTab}
          onSelect={(key) => {
            if (key !== "qr") setWingTab(key);
          }}
          items={[
            { key: "home", label: "Trang chủ", icon: "home" },
            { key: "routes", label: "Tuyến", icon: "pin" },
            { key: "qr", label: "Mã QR", icon: "qr", raised: true },
            { key: "history", label: "Lịch sử", icon: "clock" },
            { key: "account", label: "Tài khoản", icon: "user" },
          ]}
        />
      </View>
      <Button label="Thử Keystore" variant="outline" onPress={() => router.push("/dev/keystore")} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.trangNga },
  content: { padding: space.lg, gap: space.lg },
  stack: { gap: space.sm },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.md, alignItems: "center" },
  bar: { marginHorizontal: -space.lg },
});
