import React, { useState } from "react";
import { Redirect, useNavigation, useRouter } from "expo-router";
import { Button } from "@ticketbus/ui-mobile";
import { OtpForm } from "../features/auth/OtpForm";
import { formatPhone } from "../features/auth/phone";
import { Header, SheetScreen } from "../features/common/ui";
import { needsNewCode, OTP_LENGTH, otpErrorMessage } from "../logic/otp";
import { formatApiError, pendingOtpFrom, usePassengerApi, useSingleAction } from "../lib/api";

/** G2 · Nhập mã OTP. */
export default function OtpRoute() {
  const router = useRouter();
  const navigation = useNavigation();
  const { api, pendingOtp, setPendingOtp, applyLogin, registerThisDevice } = usePassengerApi();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [blocked, setBlocked] = useState(false);
  const [done, setDone] = useState(false);

  const { run: verify, busy } = useSingleAction(async () => {
    if (!pendingOtp || code.length !== OTP_LENGTH) return;
    setError(undefined);
    let userId: string;
    try {
      const res = await api.verifyPassengerOtp(pendingOtp.phone, pendingOtp.challengeId, code, "Android");
      setDone(true);
      await applyLogin(res);
      userId = res.session.user_id;
    } catch (err) {
      const info = formatApiError(err);
      setError(otpErrorMessage(info.code, info.message));
      setBlocked(needsNewCode(info.code));
      return;
    }
    let needsChange = false;
    try {
      needsChange = (await registerThisDevice(userId)).kind === "change_required";
    } catch {
      // Chưa đăng ký được máy: màn Mã QR sẽ thử lại và báo lỗi
    }
    let askEkycOnboarding = false;
    if (!needsChange) {
      try {
        const profile = await api.getPassengerMe();
        if (!profile.ekyc_verified && !profile.full_name) {
          askEkycOnboarding = true;
        }
      } catch {
        // Không chặn đăng nhập nếu không tải được hồ sơ
      }
    }
    // Bỏ G1, G2 khỏi chồng màn để nút Back không quay lại
    const homeRoute = { name: "(tabs)", params: { screen: "home" } };
    const routes = needsChange
      ? [homeRoute, { name: "change-device" }]
      : askEkycOnboarding
        ? [homeRoute, { name: "ekyc", params: { onboarding: "1" } }]
        : [homeRoute];
    navigation.reset({
      index: routes.length - 1,
      routes,
    } as never);
    setPendingOtp(null);
  });

  const { run: resend, busy: resending } = useSingleAction(async () => {
    if (!pendingOtp) return;
    setError(undefined);
    try {
      const res = await api.requestPassengerOtp(pendingOtp.phone);
      setPendingOtp(pendingOtpFrom(pendingOtp.phone, res));
      setCode("");
      setBlocked(false);
    } catch (err) {
      const info = formatApiError(err);
      setError(otpErrorMessage(info.code, info.message));
    }
  });

  if (!pendingOtp) return done ? null : <Redirect href="/" />;

  return (
    <SheetScreen
      header={<Header title="Nhập mã xác nhận" onBack={() => router.back()} />}
      footer={<Button label="Xác nhận" onPress={() => void verify()} disabled={code.length !== OTP_LENGTH || blocked} loading={busy} />}
    >
      <OtpForm
        phone={formatPhone(pendingOtp.phone)}
        code={code}
        onChange={(v) => {
          setCode(v);
          if (!blocked) setError(undefined);
        }}
        error={error}
        devOtp={pendingOtp.devOtp}
        sentAt={pendingOtp.sentAt}
        expiresIn={pendingOtp.expiresIn}
        blocked={blocked}
        resending={resending}
        onResend={() => void resend()}
      />
    </SheetScreen>
  );
}
