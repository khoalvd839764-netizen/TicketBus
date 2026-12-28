import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, type TextInput as RNTextInput } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Txt } from "@ticketbus/ui-mobile";
import { AuthInput, StaffAuthShell } from "../features/common/StaffAuthShell";
import { useStaffApi } from "../lib/staffApi";
import { formatStaffError } from "../lib/staffLogic";

/** R1: Đăng nhập App Nhân viên. */
export default function StaffLoginScreen() {
  const router = useRouter();
  const { api, hydrated, session, unitConfirmed, notice, applyLogin } = useStaffApi();
  const passwordRef = useRef<RNTextInput>(null);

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
    <StaffAuthShell animatedLogo>
      {notice ? <Alert title={notice} /> : null}
      {error ? <Alert tone="chan" title="Không đăng nhập được" message={error} /> : null}
      <AuthInput
        label="Tài khoản"
        value={username}
        onChangeText={(v) => {
          setUsername(v);
          setError(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <AuthInput
        ref={passwordRef}
        label="Mật khẩu"
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
        passwordToggle
        returnKeyType="done"
        onSubmitEditing={() => void handleLogin()}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Quên mật khẩu"
        hitSlop={8}
        style={styles.forgot}
        onPress={() => router.push("/change-password")}
      >
        <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
          Quên mật khẩu
        </Txt>
      </Pressable>
      <Button label="Đăng nhập" loading={busy} onPress={() => void handleLogin()} />
    </StaffAuthShell>
  );
}

const styles = StyleSheet.create({
  forgot: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
});
