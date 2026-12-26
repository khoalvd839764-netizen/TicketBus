import React, { useEffect, useState } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Logo, TextInput, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { useLock } from "../features/common/ui";
import { DEVICE_KIND_KEY } from "../features/exit-reader/keys";
import { errorCode, formatPosError, usePosApi } from "../lib/api";
import { ApiError } from "@ticketbus/api-client";

/** A1: đăng nhập trên máy POS. */
export default function LoginRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { api, hydrated, session, device, shift, log, summary, notice, setNotice, buildDeviceProof, applyActiveLogin, setDeviceStatus, queue, drainState, readerBlocker } = usePosApi();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, run] = useLock();
  /** Máy đầu đọc không được hiện form đăng nhập soát vé, kể cả trong chốc lát. */
  const [deviceKind, setDeviceKind] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void SecureStore.getItemAsync(DEVICE_KIND_KEY).then(setDeviceKind);
  }, []);

  if (!hydrated || deviceKind === undefined) return null;
  if (deviceKind === "EXIT_READER") return <Redirect href="/exit-reader" />;
  if (session) {
    return <Redirect href={summary ? "/close-shift" : shift ? (log?.trip ? "/scan" : "/trip-start") : "/shift"} />;
  }

  const login = () =>
    run(async () => {
      if (!username.trim() || !password) {
        setError("Nhập đủ tài khoản và mật khẩu.");
        return;
      }
      setError(null);
      setInfo(null);
      setNotice(null);
      try {
        const res = await api.posLogin({ username: username.trim(), password, device: await buildDeviceProof() });
        setPassword("");
        if (res.device_status === "ACTIVE") await applyActiveLogin(res);
        else if (res.device_status === "PENDING") {
          setDeviceStatus({ kind: "PENDING", pending: res });
          router.replace("/device");
        } else setInfo(`Đã chuẩn bị máy ${res.device.name} cho ${res.device.company_name}. Nhân viên đăng nhập để dùng.`);
      } catch (err) {
        if (err instanceof ApiError && errorCode(err) === "DEVICE_REJECTED") {
          setDeviceStatus({ kind: "REJECTED", reason: err.problem.reason });
          router.replace("/device");
        } else if (err instanceof ApiError && errorCode(err) === "COMPANY_MISMATCH") {
          setDeviceStatus({
            kind: "COMPANY_MISMATCH",
            deviceCompanyName: err.problem.device_company_name,
            userCompanyName: err.problem.user_company_name,
          });
          router.replace("/device");
        } else setError(formatPosError(err));
      }
    });

  const setUpReader = () =>
    run(async () => {
      const blocker = await readerBlocker();
      if (blocker) setError(blocker);
      else router.push("/exit-reader");
    });

  const change = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <ScrollView contentContainerStyle={styles.grow} keyboardShouldPersistTaps="handled">
        <View style={[styles.brand, { paddingTop: insets.top + 8 }]}>
          <Logo size={180} />
          <Txt weight="bold" size={24} color={colors.trangNga} align="center">
            TicketBus Soát vé
          </Txt>
          {device ? (
            <Txt size={14} color={colors.trangNga} align="center">
              Máy {device.name}, {device.company_name}
            </Txt>
          ) : null}
        </View>
        <View style={styles.sheet}>
          {notice ? <Alert title={notice} /> : null}
          {drainState === "sending" ? <Alert title={`Máy còn ${queue.otherPending} lượt chưa gửi. Đang gửi…`} /> : null}
          {drainState === "done" ? <Alert title="Đã gửi hết" /> : null}
          <TextInput label="Tài khoản" value={username} onChangeText={change(setUsername)} autoCapitalize="none" autoCorrect={false} />
          <TextInput label="Mật khẩu" value={password} onChangeText={change(setPassword)} secureTextEntry onSubmitEditing={() => void login()} />
          {info ? <Alert title="Đã chuẩn bị máy" message={info} /> : null}
          {error ? <Alert tone="chan" title="Không đăng nhập được" message={error} /> : null}
        </View>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 20 }]}>
        <Button label="Đăng nhập" onPress={() => void login()} loading={busy} />
        <Button variant="outline" label="Đặt làm đầu đọc cửa ra" onPress={() => void setUpReader()} disabled={busy} />
      </View>
      <DevTools scope="login" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  grow: { flexGrow: 1 },
  brand: { alignItems: "center", gap: 6, paddingBottom: 24, paddingHorizontal: 16 },
  sheet: {
    flexGrow: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 22,
    gap: 14,
  },
  footer: { backgroundColor: colors.trangNga, paddingHorizontal: 22, paddingTop: 10, gap: 10 },
});
