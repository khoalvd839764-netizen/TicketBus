import React, { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";
import { ApiError, createApiClient, type HealthResponse, type TokenResponse } from "@ticketbus/api-client";
import { colors, space } from "@ticketbus/tokens";
import {
  Alert,
  Button,
  GlassPanel,
  RouteBadge,
  SessionCard,
  StatusBadge,
  TextInput,
} from "@ticketbus/ui-mobile";

export default function PosHome() {
  const mode = (process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real") as "mock" | "real";
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080";
  const api = useMemo(() => createApiClient({ baseUrl, mode }), [baseUrl, mode]);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [username, setUsername] = useState("soatve.08");
  const [password, setPassword] = useState("");
  const [session, setSession] = useState<TokenResponse["session"] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function checkBackend() {
    setError(null);
    try {
      setHealth(await api.health());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function handleLogin() {
    setError(null);
    try {
      const res = await api.staffLogin("pos", username, password);
      if (!("otp_required" in res)) {
        setSession(res.session);
      }
    } catch (e) {
      setError(e instanceof ApiError ? `${e.problem.code}: ${e.problem.detail}` : String(e));
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <GlassPanel>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>POS Soát vé</Text>
            <StatusBadge label={health ? "ONLINE" : "CHƯA KIỂM"} tone={health ? "tot" : "cho"} />
          </View>
          <View style={styles.row}>
            <RouteBadge refCode="08" dark />
            <Text style={styles.meta}>Khung Đợt 1 · Không có ô chọn đơn vị</Text>
          </View>
          <Button
            label={health ? `Backend OK (DB: ${health.db})` : "Kiểm kết nối Backend"}
            variant="glass"
            onPress={checkBackend}
          />
        </GlassPanel>

        <View style={styles.card}>
          {session ? (
            <>
              <SessionCard
                userName={session.full_name || session.phone_masked}
                roleLabel={session.roles.map((r) => r.role).join(", ")}
                companyName={session.company_id || "—"}
                deviceName={session.device_label || "POS"}
              />
              <Button label="Đăng xuất thử" variant="secondary" onPress={() => setSession(null)} />
            </>
          ) : (
            <>
              <TextInput label="Tài khoản nhân viên" value={username} onChangeText={setUsername} />
              <TextInput
                label="Mật khẩu"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="Nhập mật khẩu"
              />
              <Button label="Đăng nhập POS" onPress={handleLogin} />
            </>
          )}
          {error ? <Alert title="Lỗi" message={error} tone="xau" /> : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.xanhDongCo },
  container: { padding: space.lg, gap: space.lg },
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  title: { color: colors.vangDong, fontSize: 22, fontWeight: "700" },
  meta: { color: colors.trangNga, fontSize: 13 },
  card: {
    backgroundColor: colors.trangNga,
    borderRadius: 24,
    padding: space.lg,
    gap: space.md,
  },
});
