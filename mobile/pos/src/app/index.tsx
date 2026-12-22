import React, { useMemo, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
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
  Txt,
} from "@ticketbus/ui-mobile";

export default function PosHome() {
  const mode = (process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real") as "mock" | "real";
  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080";
  const api = useMemo(() => createApiClient({ baseUrl, mode, client: "pos" }), [baseUrl, mode]);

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
            <Txt weight="bold" size={22} color={colors.trangNga}>
              POS Soát vé
            </Txt>
            <StatusBadge label={health ? "ONLINE" : "CHƯA KIỂM"} tone={health ? "tot" : "cho"} />
          </View>
          <View style={styles.row}>
            <RouteBadge refCode="08" />
            <Txt size={13} color={colors.trangNga}>
              Màn thử đợt 1, giao diện thật ở FE03
            </Txt>
          </View>
          <Button
            label={health ? `Backend OK (DB: ${health.db})` : "Kiểm kết nối Backend"}
            variant="onDark"
            onPress={checkBackend}
          />
        </GlassPanel>

        <View style={styles.card}>
          {session ? (
            <>
              <SessionCard
                userName={session.full_name || session.phone_masked}
                unitLine={session.roles.map((r) => r.role).join(", ")}
                deviceName={session.device_label || "POS"}
              />
              <Button label="Đăng xuất thử" variant="outline" onPress={() => setSession(null)} />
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
          {error ? <Alert title="Lỗi" message={error} tone="chan" /> : null}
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
  card: {
    backgroundColor: colors.trangNga,
    borderRadius: 24,
    padding: space.lg,
    gap: space.md,
  },
});
