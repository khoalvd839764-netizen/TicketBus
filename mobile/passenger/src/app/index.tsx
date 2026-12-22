import React, { useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import { createApiClient, type HealthResponse } from "@ticketbus/api-client";
import { colors, fontSizes, space } from "@ticketbus/tokens";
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
} from "@ticketbus/ui-mobile";

export default function PassengerHome() {
  const router = useRouter();
  const mode = (process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real") as "mock" | "real";
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080";
  const api = useMemo(() => createApiClient({ baseUrl, mode }), [baseUrl, mode]);

  const [tab, setTab] = useState("home");
  const [phone, setPhone] = useState("0910000001");
  const [largeText, setLargeText] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [otpNote, setOtpNote] = useState<string | null>(null);

  const scale = largeText ? 1.3 : 1;

  async function checkBackend() {
    setHealthErr(null);
    try {
      setHealth(await api.health());
    } catch (e) {
      setHealth(null);
      setHealthErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function testOtpRequest() {
    setOtpNote(null);
    try {
      const res = await api.requestPassengerOtp(phone);
      setOtpNote(
        res.dev_otp
          ? `Đã gửi OTP (dev): ${res.dev_otp} · challenge=${res.challenge_id}`
          : `Đã gửi OTP · challenge=${res.challenge_id}`,
      );
    } catch (e) {
      setOtpNote(`Lỗi OTP: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <GlassPanel>
          <View style={styles.rowBetween}>
            <Text style={[styles.glassTitle, { fontSize: fontSizes.screenTitle * scale }]}>
              TicketBus
            </Text>
            <StatusBadge label={`API: ${mode}`} tone={health ? "tot" : "cho"} />
          </View>
          <Text style={[styles.glassBody, { fontSize: fontSizes.caption * scale }]}>
            Kiểm dấu tiếng Việt: Đặng Ắp Ế Ổ Ụ Quẹt vé tuyến 150 — đường Nguyễn Siêu.
          </Text>
          <View style={styles.row}>
            <RouteBadge refCode="01" dark />
            <RouteBadge refCode="08" dark />
            <RouteBadge refCode="150" dark />
          </View>
          <Button
            label={health ? `Backend OK (DB: ${health.db})` : "Kiểm kết nối Backend"}
            variant="glass"
            onPress={checkBackend}
          />
          {healthErr ? <Text style={styles.errLight}>{healthErr}</Text> : null}
        </GlassPanel>

        <View style={styles.card}>
          <Text style={[styles.sectionTitle, { fontSize: fontSizes.sectionTitle * scale }]}>
            Đăng nhập OTP nhanh (thử nối BE00)
          </Text>
          <TextInput label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
          <Button label="Gửi mã OTP" onPress={testOtpRequest} />
          {otpNote ? <Alert title="Kết quả OTP" message={otpNote} tone="tot" /> : null}
        </View>

        <View style={styles.card}>
          <Text style={[styles.sectionTitle, { fontSize: fontSizes.sectionTitle * scale }]}>
            Xem thử bộ component (@ticketbus/ui-mobile)
          </Text>
          <Button
            label={largeText ? "Chữ lớn 130%: BẬT" : "Bật chữ lớn 130%"}
            variant="secondary"
            onPress={() => setLargeText((v) => !v)}
          />
          <View style={styles.stack}>
            <Button label="Primary" variant="primary" />
            <Button label="Secondary" variant="secondary" />
            <Button label="Glass" variant="glass" />
            <Button label="Danger" variant="danger" />
            <Button label="Warning" variant="warning" />
            <Button label="Ghost" variant="ghost" />
            <Button label="Table (42px)" variant="table" />
          </View>
          <View style={styles.row}>
            <StatusBadge label="Hợp lệ" tone="tot" />
            <StatusBadge label="Chờ duyệt" tone="cho" />
            <StatusBadge label="Từ chối" tone="xau" />
            <StatusBadge label="Offline" tone="trungTinh" />
          </View>
          <View style={styles.row}>
            <Icon name="home" color={colors.xanhXeBuyt} />
            <Icon name="qr" color={colors.muc} />
            <Icon name="check" color={colors.hopLe} />
            <Icon name="lock" color={colors.tuChoi} />
          </View>
          <SessionCard
            userName="Trần Gia Bảo"
            roleLabel="PASSENGER"
            companyName="Toàn hệ thống"
            deviceName="Android Keystore Spike"
          />
          <Alert title="Cảnh báo số dư" message="Tuyến 150 cần tối thiểu 15.000đ khi lên xe." tone="cho" />
          <Button
            label="Mở màn thử nghiệm Android Keystore"
            variant="secondary"
            onPress={() => router.push("/keystore")}
          />
        </View>
      </ScrollView>

      <BottomBar
        activeKey={tab}
        onSelect={setTab}
        items={[
          { key: "home", label: "Trang chủ", icon: "⌂" },
          { key: "qr", label: "QR", icon: "▣" },
          { key: "routes", label: "Tuyến", icon: "🚌" },
          { key: "me", label: "Tài khoản", icon: "◆" },
        ]}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.khoiNen },
  container: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  row: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, alignItems: "center" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.sm },
  glassTitle: { color: colors.vangDong, fontWeight: "700" },
  glassBody: { color: colors.trangNga, lineHeight: 22 },
  errLight: { color: "#FCA5A5", fontSize: 13 },
  card: {
    backgroundColor: colors.trangNga,
    borderRadius: 24,
    padding: space.lg,
    gap: space.md,
    borderWidth: 1,
    borderColor: colors.duongKe,
  },
  sectionTitle: { color: colors.muc, fontWeight: "700" },
  stack: { gap: space.sm },
});
