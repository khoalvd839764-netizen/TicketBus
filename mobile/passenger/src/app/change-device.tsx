import React, { useState } from "react";
import { BackHandler, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";
import { OtpForm } from "../features/auth/OtpForm";
import { Backdrop, Header, SheetScreen } from "../features/common/ui";
import { needsNewCode, OTP_LENGTH, otpErrorMessage } from "../logic/otp";
import { formatApiError, pendingOtpFrom, usePassengerApi, useSingleAction, type PendingOtp } from "../lib/api";

/** G4 · Tài khoản đang dùng trên máy khác: xác nhận bằng OTP rồi chuyển sang máy này. */
export default function ChangeDeviceRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const { api, session, registerThisDevice } = usePassengerApi();
  const [otp, setOtp] = useState<PendingOtp | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [blocked, setBlocked] = useState(false);

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.dismissTo("/home");
  };

  // Đang nhập mã thì Back quay về câu hỏi, không thoát luôn
  useFocusEffect(
    React.useCallback(() => {
      if (!otp) return undefined;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        setOtp(null);
        return true;
      });
      return () => sub.remove();
    }, [otp]),
  );

  const { run: sendCode, busy: sending } = useSingleAction(async () => {
    setError(undefined);
    try {
      const res = await api.requestPassengerDeviceChangeOtp();
      setOtp(pendingOtpFrom(session?.phone_masked ?? "", res));
      setCode("");
      setBlocked(false);
    } catch (err) {
      const info = formatApiError(err);
      setError(otpErrorMessage(info.code, info.message));
    }
  });

  const { run: confirm, busy: confirming } = useSingleAction(async () => {
    if (!otp || !session || code.length !== OTP_LENGTH) return;
    setError(undefined);
    try {
      const res = await registerThisDevice(session.user_id, { challenge_id: otp.challengeId, code });
      if (res.kind !== "registered") {
        setError("Chưa chuyển được sang máy này. Vui lòng thử lại.");
        return;
      }
      if (from === "qr") router.replace("/qr");
      else leave();
    } catch (err) {
      const info = formatApiError(err);
      setError(otpErrorMessage(info.code, info.message));
      setBlocked(needsNewCode(info.code));
    }
  });

  if (!session) return null;

  if (otp) {
    return (
      <SheetScreen
        header={<Header title="Nhập mã xác nhận" onBack={() => setOtp(null)} />}
        footer={
          <Button label="Xác nhận" onPress={() => void confirm()} disabled={code.length !== OTP_LENGTH || blocked} loading={confirming} />
        }
      >
        <OtpForm
          phone={otp.phone}
          code={code}
          onChange={(v) => {
            setCode(v);
            if (!blocked) setError(undefined);
          }}
          error={error}
          devOtp={otp.devOtp}
          sentAt={otp.sentAt}
          expiresIn={otp.expiresIn}
          blocked={blocked}
          resending={sending}
          onResend={() => void sendCode()}
        />
      </SheetScreen>
    );
  }

  return (
    <View style={styles.screen}>
      <Backdrop />
      <Header title="Dùng trên máy này?" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}>
        <GlassPanel radius={60} style={styles.glass}>
          <View style={styles.phones}>
            <Icon name="phone" size={60} color={colors.trangNga} />
            <Icon name="chev" size={32} color={colors.vangDong} />
            <Icon name="phone" size={60} color={colors.vangDong} />
          </View>
          <Txt weight="bold" size={22} color={colors.trangNga}>
            Mã QR trên máy cũ sẽ ngừng hoạt động
          </Txt>
          <Txt color={colors.trangNga}>Tài khoản đang dùng trên một điện thoại khác.</Txt>
        </GlassPanel>
        <Txt color={colors.trangNga} style={styles.note}>
          Số dư, vé tháng và thẻ NFC giữ nguyên.
        </Txt>
        {error ? (
          <Txt weight="semibold" color={colors.vangDong} style={styles.note} accessibilityLiveRegion="polite">
            {error}
          </Txt>
        ) : null}
        <View style={styles.actions}>
          <Button label="Hủy" variant="onDark" onPress={leave} style={styles.cancel} />
          <Button label="Chuyển sang máy này" variant="accent" onPress={() => void sendCode()} loading={sending} style={styles.go} />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  content: { flexGrow: 1, paddingHorizontal: 14 },
  glass: { minHeight: 360, justifyContent: "flex-end", gap: 14, paddingBottom: 60 },
  phones: { flexDirection: "row", alignItems: "center", gap: 24, marginBottom: 30 },
  note: { marginTop: 18, marginHorizontal: 8 },
  actions: { flexGrow: 1, flexDirection: "row", alignItems: "flex-end", gap: 10, paddingTop: 24 },
  cancel: { width: 96 },
  go: { flex: 1 },
});
