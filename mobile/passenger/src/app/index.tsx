import React, { useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { createApiClient } from "@ticketbus/api-client";
import { PhoneScreen } from "../features/auth/PhoneScreen";
import { isValidPhone, normalizePhone } from "../features/auth/phone";

/** G1 · Nhập số điện thoại. */
export default function PhoneRoute() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);
  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080",
        mode: process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real",
        client: "passenger",
      }),
    [],
  );

  async function submit() {
    if (!isValidPhone(phone)) {
      setError("Số điện thoại gồm 10 chữ số, bắt đầu bằng 0.");
      return;
    }
    setError(undefined);
    setSending(true);
    try {
      await api.requestPassengerOtp(normalizePhone(phone));
      // TODO FE02: mở G2 nhập mã OTP. Trước lúc đó, bản dev mở thẳng Trang chủ mẫu để xem giao diện.
      if (__DEV__) router.push("/home");
    } catch {
      setError("Chưa gửi được mã. Kiểm tra mạng rồi thử lại.");
    } finally {
      setSending(false);
    }
  }

  return (
    <PhoneScreen
      phone={phone}
      onChangePhone={(value) => {
        setPhone(value);
        setError(undefined);
      }}
      error={error}
      sending={sending}
      onSubmit={submit}
      // TODO FE08: mở M4. FE02 yêu cầu ẩn nút này ở bản phát hành tới khi có M4.
      onBrowseRoutes={__DEV__ ? () => setError("Màn Xem tuyến và giá làm ở gói FE08.") : undefined}
    />
  );
}
