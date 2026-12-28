import React, { useEffect, useRef, useState } from "react";
import { Alert as Dialog, Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, TextInput as RNTextInput, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { colors, fontSizes, radii, space } from "@ticketbus/tokens";
import { Alert, Button, fontFamily, Logo, TextInput, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { useLayout } from "../features/common/layout";
import { TextLink, useLock } from "../features/common/ui";
import { DEVICE_KIND_KEY } from "../features/exit-reader/keys";
import { errorCode, formatPosError, usePosApi } from "../lib/api";
import { ApiError } from "@ticketbus/api-client";

/** A1: đăng nhập trên máy POS. */
export default function LoginRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tablet, wide } = useLayout();
  const { api, hydrated, session, device, shift, log, summary, notice, setNotice, buildDeviceProof, applyActiveLogin, setDeviceStatus, queue, drainState, readerBlocker } = usePosApi();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pwFocused, setPwFocused] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, run] = useLock();
  const scrollRef = useRef<ScrollView>(null);
  const passwordRef = useRef<RNTextInput>(null);
  /** Máy đầu đọc không được hiện form đăng nhập soát vé, kể cả trong chốc lát. */
  const [deviceKind, setDeviceKind] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void SecureStore.getItemAsync(DEVICE_KIND_KEY).then(setDeviceKind);
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () => {
      setKeyboardOpen(true);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    });
    const hideSub = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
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
    Dialog.alert(
      "Đặt máy làm đầu đọc cửa ra?",
      "Máy sẽ chỉ nhận quẹt xuống, không bán vé hay soát vé lên nữa.",
      [
        { text: "Hủy", style: "cancel" },
        {
          text: "Tiếp tục",
          onPress: () =>
            void run(async () => {
              const blocker = await readerBlocker();
              if (blocker) setError(blocker);
              else router.push("/exit-reader");
            }),
        },
      ],
    );

  const change = (set: (v: string) => void) => (v: string) => {
    set(v);
    setError(null);
  };

  const brand = (
    <View style={[styles.brand, wide ? styles.brandWide : { paddingTop: insets.top + 8 }]}>
      <Logo size={keyboardOpen ? 72 : 180} />
      <Txt weight="bold" size={24} color={colors.trangNga} align="center">
        TicketBus Soát vé
      </Txt>
      {device ? (
        <Txt size={14} color={colors.trangNga} align="center">
          Máy {device.name}, {device.company_name}
        </Txt>
      ) : null}
    </View>
  );

  const form = (
    <View style={[styles.formInner, wide && styles.formWideInner]}>
      {notice ? <Alert title={notice} /> : null}
      {drainState === "sending" ? <Alert title={`Máy còn ${queue.otherPending} lượt chưa gửi. Đang gửi…`} /> : null}
      {drainState === "done" ? <Alert title="Đã gửi hết" /> : null}
      <TextInput
        label="Tài khoản"
        value={username}
        onChangeText={change(setUsername)}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
        blurOnSubmit={false}
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <View style={styles.pwWrap}>
        <Txt weight="medium" size={fontSizes.caption} color={colors.chuPhu}>
          Mật khẩu
        </Txt>
        <RNTextInput
          ref={passwordRef}
          accessibilityLabel="Mật khẩu"
          placeholderTextColor={colors.chuPhu}
          cursorColor={colors.xanhXeBuyt}
          selectionColor={colors.vangDong}
          value={password}
          onChangeText={change(setPassword)}
          secureTextEntry
          returnKeyType="done"
          onFocus={() => {
            setPwFocused(true);
            setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
          }}
          onBlur={() => setPwFocused(false)}
          onSubmitEditing={() => void login()}
          style={[
            styles.pwInput,
            {
              borderColor: pwFocused ? colors.xanhXeBuyt : colors.duongKe,
              borderWidth: pwFocused ? 2 : 1.5,
              paddingHorizontal: pwFocused ? 16 : 16.5,
            },
          ]}
        />
      </View>
      <Button label="Đăng nhập" onPress={() => void login()} loading={busy} style={styles.loginBtn} />
      {info ? <Alert title="Đã chuẩn bị máy" message={info} /> : null}
      {error ? <Alert tone="chan" title="Không đăng nhập được" message={error} /> : null}
      {keyboardOpen ? null : (
        <View style={styles.readerLink}>
          <TextLink label="Đặt làm đầu đọc cửa ra" color={colors.chuPhu} onPress={setUpReader} />
        </View>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      {wide ? (
        <View style={[styles.wideRoot, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
          <View style={styles.wideBrandCol}>{brand}</View>
          <ScrollView
            ref={scrollRef}
            style={styles.wideFormCol}
            contentContainerStyle={styles.wideFormScroll}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.wideCard}>{form}</View>
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.grow, { paddingBottom: keyboardOpen ? 16 : 0 }]}
          keyboardShouldPersistTaps="handled"
        >
          {brand}
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }, tablet && styles.sheetTablet]}>
            {form}
          </View>
        </ScrollView>
      )}
      <DevTools scope="login" />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  grow: { flexGrow: 1 },
  wideRoot: { flex: 1, flexDirection: "row" },
  wideBrandCol: { width: "42%", alignItems: "center", justifyContent: "center" },
  wideFormCol: { flex: 1 },
  wideFormScroll: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  wideCard: {
    width: "100%",
    maxWidth: 460,
    backgroundColor: colors.trangNga,
    borderRadius: 32,
    paddingHorizontal: 24,
    paddingVertical: 28,
  },
  brand: { alignItems: "center", gap: 6, paddingBottom: 24, paddingHorizontal: 16 },
  brandWide: { paddingBottom: 0 },
  sheet: {
    flexGrow: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 22,
    paddingTop: 22,
  },
  sheetTablet: { width: "100%", maxWidth: 720, alignSelf: "center" },
  formInner: { gap: 14 },
  formWideInner: { gap: 14 },
  pwWrap: { gap: space.xs + 2 },
  pwInput: {
    minHeight: 54,
    borderRadius: radii.input,
    backgroundColor: "#FFFFFF",
    color: colors.muc,
    fontFamily: fontFamily.medium,
    fontSize: fontSizes.body,
    includeFontPadding: false,
  },
  loginBtn: { marginTop: 4 },
  readerLink: { alignItems: "center", marginTop: 6 },
});
