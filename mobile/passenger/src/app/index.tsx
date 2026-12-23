import React, { useEffect, useState } from "react";
import { Redirect, useRouter } from "expo-router";
import { PhoneScreen } from "../features/auth/PhoneScreen";
import { isValidPhone, normalizePhone } from "../features/auth/phone";
import { formatApiError, pendingOtpFrom, usePassengerApi, useSingleAction } from "../lib/api";

/** G1 · Nhập số điện thoại. */
export default function PhoneRoute() {
  const router = useRouter();
  const { api, hydrated, session, setPendingOtp } = usePassengerApi();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string>();

  const { run: submit, busy } = useSingleAction(async () => {
    if (!isValidPhone(phone)) {
      setError("Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.");
      return;
    }
    setError(undefined);
    try {
      const normalized = normalizePhone(phone);
      const res = await api.requestPassengerOtp(normalized);
      setPendingOtp(pendingOtpFrom(normalized, res));
      router.push("/otp");
    } catch (err) {
      setError(formatApiError(err).message);
    }
  });

  useEffect(() => {
    setError(undefined);
  }, [phone]);

  if (!hydrated) return null;
  if (session) return <Redirect href="/home" />;

  return (
    <PhoneScreen
      phone={phone}
      onChangePhone={setPhone}
      error={error}
      sending={busy}
      onSubmit={() => void submit()}
      onBrowseRoutes={() => router.push("/routes")}
    />
  );
}
