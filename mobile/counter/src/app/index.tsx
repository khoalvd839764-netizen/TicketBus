import React, { useRef, useState } from "react";
import { View, type TextInput as RNTextInput } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { ApiError } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Txt } from "@ticketbus/ui-mobile";
import { CounterAuthInput, CounterAuthShell } from "../features/common/CounterAuthShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatDeviceLabel, formatDeviceName } from "../lib/counterLogic";

/** U5: Đăng nhập thu ngân hoặc IT chuẩn bị máy quầy. */
export default function CounterLoginScreen() {
  const router = useRouter();
  const passwordRef = useRef<RNTextInput>(null);
  const {
    api,
    hydrated,
    session,
    shift,
    device,
    saveDeviceMeta,
    notice,
    setNotice,
    buildProof,
    applyLoginSuccess,
    setDeviceState,
  } = useCounterApi();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!hydrated) return null;
  if (session) {
    return <Redirect href={shift ? "/home" : "/open-shift"} />;
  }

  const handleLogin = async () => {
    if (busy) return;
    if (!username.trim() || !password) {
      setError("Vui lòng nhập đầy đủ tài khoản và mật khẩu.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    setNotice(null);
    try {
      const proof = await buildProof();
      const res = await api.counterLogin({
        username: username.trim(),
        password,
        ...proof,
        device_name: "Máy quầy",
      });
      if (res.device_status === "ACTIVE" && res.access_token) {
        setPassword("");
        await applyLoginSuccess(res);
      } else if (res.device_status === "PENDING") {
        setDeviceState({
          kind: "PENDING",
          enrollmentId: res.enrollment_id ?? "",
          pairingCode: res.pairing_code ?? "",
          pollAfterSeconds: res.poll_after_seconds ?? 5,
          username: username.trim(),
          password,
        });
        router.replace("/device");
      } else if (res.device_status === "PREPARED") {
        setUsername("");
        setPassword("");
        if (res.device) {
          await saveDeviceMeta({
            id: res.device.id,
            name: res.device.name,
            kind: "COUNTER",
            company_name: res.device.company_name,
          });
        }
        const preparedName = formatDeviceName(res.device?.name, "máy quầy");
        setInfo(
          `Đã chuẩn bị ${preparedName} cho ${res.device?.company_name ?? "đơn vị"}. Thu ngân đăng nhập để mở ca.`,
        );
      } else {
        setError(res.message ?? "Không đăng nhập được trên máy này.");
      }
    } catch (err) {
      if (err instanceof ApiError && err.problem.code === "DEVICE_REJECTED") {
        setDeviceState({ kind: "REJECTED", reason: err.problem.reason as string | undefined });
        router.replace("/device");
      } else if (err instanceof ApiError && err.problem.code === "COMPANY_MISMATCH") {
        setDeviceState({
          kind: "COMPANY_MISMATCH",
          deviceCompanyName: err.problem.device_company_name as string | undefined,
          userCompanyName: err.problem.user_company_name as string | undefined,
          username: username.trim(),
        });
        router.replace("/device");
      } else {
        setError(formatCounterError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const deviceLabel = formatDeviceLabel(device);

  return (
    <CounterAuthShell deviceLabel={deviceLabel}>
      <View style={{ gap: 6 }}>
        <Txt weight="bold" size={30} color={colors.muc}>
          Đăng nhập
        </Txt>
        <Txt size={15} color={colors.chuPhu}>
          {device?.company_name ? `Dành cho thu ngân của ${device.company_name}` : "Dành cho thu ngân hoặc IT chuẩn bị máy quầy"}
        </Txt>
      </View>

      {notice ? <Alert title={notice} /> : null}
      {info ? <Alert title="Đã chuẩn bị máy" message={info} /> : null}
      {error ? <Alert tone="chan" title="Không đăng nhập được" message={error} /> : null}

      <CounterAuthInput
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
      <CounterAuthInput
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

      <Button label="Đăng nhập" loading={busy} onPress={() => void handleLogin()} />
    </CounterAuthShell>
  );
}
