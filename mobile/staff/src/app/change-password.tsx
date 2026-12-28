import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { ApiError } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import { formatStaffError } from "../lib/staffLogic";

const CHANGE_PASSWORD_ERRORS: Record<string, string> = {
  WRONG_OLD_PASSWORD: "Mật khẩu hiện tại không chính xác.",
  PASSWORD_SAME_AS_OLD: "Mật khẩu mới phải khác mật khẩu hiện tại.",
  RATE_LIMITED: "Bạn thao tác quá nhanh. Vui lòng thử lại sau ít phút.",
};

function formatChangePasswordError(err: unknown): string {
  if (err instanceof ApiError && err.problem.code && CHANGE_PASSWORD_ERRORS[err.problem.code]) {
    return CHANGE_PASSWORD_ERRORS[err.problem.code];
  }
  return formatStaffError(err);
}

/** Đổi mật khẩu bằng mật khẩu cũ khi đã đăng nhập, hoặc đặt lại qua OTP khi quên mật khẩu. */
export default function ChangePasswordScreen() {
  const router = useRouter();
  const { api, online, session, signOut, setNotice } = useStaffApi();
  const signedIn = !!session;
  const [mode, setMode] = useState<"change" | "reset">(signedIn ? "change" : "reset");
  const [phoneHint, setPhoneHint] = useState<string | null>(null);

  const [oldPassword, setOldPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  // Server chỉ trả số đã che nên không điền sẵn được, chỉ gợi ý để người dùng nhận ra số của mình
  useEffect(() => {
    if (!signedIn) {
      setMode("reset");
      return;
    }
    api
      .getStaffMe()
      .then((me) => setPhoneHint(me.phone_masked))
      .catch(() => undefined);
  }, [api, signedIn]);

  const clearPasswords = () => {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
  };

  const switchToReset = () => {
    clearPasswords();
    setError(null);
    setMode("reset");
  };

  const switchToChange = () => {
    clearPasswords();
    setChallengeId(null);
    setCode("");
    setError(null);
    setMode("change");
  };

  const submitChangePassword = async () => {
    if (busy) return;
    if (!oldPassword) {
      setError("Nhập mật khẩu hiện tại.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Mật khẩu mới phải từ 8 ký tự trở lên.");
      return;
    }
    if (newPassword === oldPassword) {
      setError(CHANGE_PASSWORD_ERRORS.PASSWORD_SAME_AS_OLD);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Mật khẩu nhập lại không khớp.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.changePassword("staff", { old_password: oldPassword, new_password: newPassword });
      clearPasswords();
      // Server đã thu hồi mọi phiên: xóa phiên cục bộ, báo ở màn đăng nhập và tránh vòng lặp 401
      await signOut({ remote: false });
      setNotice("Đã đổi mật khẩu thành công. Các phiên cũ đã bị thu hồi, vui lòng đăng nhập lại.");
      if (router.canDismiss()) router.dismissAll();
      router.replace("/");
    } catch (err) {
      setError(formatChangePasswordError(err));
    } finally {
      setBusy(false);
    }
  };

  const requestOtp = async () => {
    if (!phone.trim()) {
      setError("Nhập số điện thoại gắn với tài khoản.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ch = await api.requestPasswordReset(phone.trim());
      setChallengeId(ch.challenge_id);
    } catch (err) {
      setError(formatChangePasswordError(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmReset = async () => {
    if (!challengeId || code.length !== 6) {
      setError("Nhập đủ 6 chữ số OTP.");
      return;
    }
    if (newPassword.length < 8) {
      setError("Mật khẩu mới phải từ 8 ký tự trở lên.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Mật khẩu nhập lại không khớp.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.confirmPasswordReset(phone.trim(), challengeId, code, newPassword);
      clearPasswords();
      setDoneMsg("Đã đổi mật khẩu thành công. Các phiên cũ đã đăng xuất.");
      // Server đã đăng xuất mọi phiên: chỉ xóa dữ liệu trên máy
      await signOut({ remote: false });
    } catch (err) {
      setError(formatChangePasswordError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <StaffShell title="Đổi mật khẩu" showBack={!doneMsg} showTabs={false} sheet>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Alert title="Mật khẩu này dùng chung cho máy POS và máy quầy. Không ai ngoài bạn biết, kể cả IT." />
        {error ? <Alert tone="chan" title="Không đổi được" message={error} /> : null}
        {doneMsg ? <Alert title={doneMsg} /> : null}

        {doneMsg ? (
          <Button label="Về đăng nhập" onPress={() => router.replace("/")} />
        ) : mode === "change" && signedIn ? (
          <>
            <TextInput
              label="Mật khẩu hiện tại"
              value={oldPassword}
              onChangeText={(v) => {
                setOldPassword(v);
                setError(null);
              }}
              secureTextEntry
            />
            <TextInput
              label="Mật khẩu mới"
              value={newPassword}
              onChangeText={(v) => {
                setNewPassword(v);
                setError(null);
              }}
              secureTextEntry
            />
            <TextInput
              label="Nhập lại mật khẩu mới"
              value={confirmPassword}
              onChangeText={(v) => {
                setConfirmPassword(v);
                setError(null);
              }}
              secureTextEntry
              onSubmitEditing={() => void submitChangePassword()}
            />
            <Button
              label="Đổi mật khẩu"
              loading={busy}
              disabled={!online || busy}
              onPress={() => void submitChangePassword()}
            />
            <Pressable hitSlop={8} onPress={switchToReset}>
              <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                Quên mật khẩu hiện tại? Đặt lại bằng OTP
              </Txt>
            </Pressable>
          </>
        ) : (
          <>
            <TextInput
              label="Số điện thoại tài khoản"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              editable={!challengeId}
            />
            {phoneHint ? (
              <Txt size={13} color={colors.chuPhu}>
                Số của tài khoản này: {phoneHint}
              </Txt>
            ) : null}
            {!challengeId ? (
              <Button
                label="Gửi mã xác nhận OTP"
                loading={busy}
                disabled={!online || busy}
                onPress={() => void requestOtp()}
              />
            ) : (
              <>
                <TextInput
                  label="Mã OTP (6 chữ số)"
                  value={code}
                  onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                />
                <TextInput
                  label="Mật khẩu mới"
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                />
                <TextInput
                  label="Nhập lại mật khẩu mới"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                />
                <Button
                  label="Đổi mật khẩu"
                  loading={busy}
                  disabled={!online || busy}
                  onPress={() => void confirmReset()}
                />
              </>
            )}
            {signedIn ? (
              <Pressable hitSlop={8} onPress={switchToChange}>
                <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                  Đổi bằng mật khẩu hiện tại
                </Txt>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
});
