import React, { useState } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Alert, Backdrop, Button, Logo, TextInput, Txt } from "@ticketbus/ui-mobile";
import { useStaffApi } from "../lib/staffApi";
import { formatStaffError } from "../lib/staffLogic";

/** R1: Đăng nhập App Nhân viên. */
export default function StaffLoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, hydrated, session, unitConfirmed, notice, applyLogin } = useStaffApi();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hydrated) return null;
  if (session) {
    if (unitConfirmed === null) return null;
    return <Redirect href={unitConfirmed ? "/schedule" : "/confirm-unit"} />;
  }

  const handleLogin = async () => {
    if (busy) return;
    if (!username.trim() || !password) {
      setError("Vui lòng nhập đầy đủ tài khoản và mật khẩu.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.staffLogin("staff", username.trim(), password);
      if ("otp_required" in res) {
        setError("Tài khoản này yêu cầu xác nhận thêm mã OTP trên Web Admin.");
        return;
      }
      setPassword("");
      // Màn tự chuyển theo việc điện thoại này đã xác nhận đơn vị hay chưa
      await applyLogin(res, username.trim());
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <Backdrop />
      <ScrollView contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled">
        <View style={[styles.brand, { paddingTop: Math.max(insets.top, 28) }]}>
          <Logo size={170} />
          <Txt weight="bold" size={26} color={colors.trangNga} align="center">
            TicketBus Nhân viên
          </Txt>
        </View>

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={{ gap: 14 }}>
            {notice ? <Alert title={notice} /> : null}
            {error ? <Alert tone="chan" title="Không đăng nhập được" message={error} /> : null}
            <TextInput
              label="Tài khoản"
              value={username}
              onChangeText={(v) => {
                setUsername(v);
                setError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              label="Mật khẩu"
              value={password}
              onChangeText={(v) => {
                setPassword(v);
                setError(null);
              }}
              secureTextEntry
              onSubmitEditing={() => void handleLogin()}
            />
            <Pressable hitSlop={8} onPress={() => router.push("/change-password")}>
              <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                Quên mật khẩu
              </Txt>
            </Pressable>
          </View>

          <Button label="Đăng nhập" loading={busy} onPress={() => void handleLogin()} />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  grow: { flexGrow: 1 },
  brand: { alignItems: "center", gap: 10, paddingBottom: 28, paddingHorizontal: 18 },
  sheet: {
    flex: 1,
    width: "100%",
    maxWidth: 560,
    alignSelf: "center",
    justifyContent: "space-between",
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 26,
    gap: 20,
  },
});
