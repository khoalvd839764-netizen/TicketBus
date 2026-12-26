import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import { formatStaffError } from "../lib/staffLogic";

/** TA4/TA8: Đổi / đặt lại mật khẩu qua OTP số điện thoại tài khoản. */
export default function ChangePasswordScreen() {
  const router = useRouter();
  const { api, online, session, signOut } = useStaffApi();
  const [phoneHint, setPhoneHint] = useState<string | null>(null);

  const [phone, setPhone] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  // Server chỉ trả số đã che nên không điền sẵn được, chỉ gợi ý để người dùng nhận ra số của mình
  const signedIn = !!session;
  useEffect(() => {
    if (!signedIn) return;
    api
      .getStaffMe()
      .then((me) => setPhoneHint(me.phone_masked))
      .catch(() => undefined);
  }, [api, signedIn]);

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
      setError(formatStaffError(err));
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
      setDoneMsg("Đã đổi mật khẩu thành công. Các phiên cũ đã đăng xuất.");
      // Server đã đăng xuất mọi phiên: chỉ xóa dữ liệu trên máy
      await signOut({ remote: false });
    } catch (err) {
      setError(formatStaffError(err));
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
          </>
        )}
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
});
