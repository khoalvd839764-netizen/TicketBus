import React, { useRef, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { alerts, colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NfcPanel } from "../features/common/NfcPanel";
import { NumPad } from "../features/common/NumPad";
import { OtpInput } from "../features/common/OtpInput";
import { QrScanner } from "../features/common/QrScanner";
import { CheckLine, TipRow } from "../features/common/parts";
import { useCounterApi, type ActiveOtp } from "../lib/counterApi";
import {
  appendPhoneKey,
  createQrScanGate,
  errorCode,
  formatCounterError,
  isUuid,
  isValidPhone,
  LOOKUP_REASON_LABELS,
} from "../lib/counterLogic";

type Stage = "search" | "otp" | "self";

/** V1 (chờ khách), V5 (nhập OTP), V6 (tài khoản của chính mình). */
export default function LookupScreen() {
  const router = useRouter();
  const forReplace = useLocalSearchParams<{ replace?: string }>().replace === "1";
  const { api, online, shift, selectedReason, setActiveCustomer, setActiveCardUid, setActiveOtp } = useCounterApi();

  const [stage, setStage] = useState<Stage>("search");
  const [input, setInput] = useState("");
  const [devUid, setDevUid] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const qrGateRef = useRef(createQrScanGate());
  const busyRef = useRef(false);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!selectedReason) return <Redirect href="/home" />;

  const purpose: ActiveOtp["purpose"] = forReplace
    ? "REPLACE_CARD"
    : selectedReason === "REPORT_LOST"
      ? "REPORT_LOST"
      : "LOOKUP";

  const fail = (err: unknown) => {
    if (errorCode(err) === "SELF_ACTION_FORBIDDEN") setStage("self");
    else setError(formatCounterError(err));
  };

  const doLookup = async (params: { card_uid?: string; phone?: string; complaint_id?: string; otp?: string; qr?: string }) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.lookupCounterCustomer({
        reason: selectedReason,
        card_uid: params.card_uid,
        phone: params.phone,
        complaint_id: params.complaint_id,
        otp_challenge_id: params.otp,
        qr: params.qr,
      });
      setActiveCustomer(res);
      setActiveCardUid(params.card_uid ?? null);
      // Mã vừa tra cứu còn dùng được một lần cho đúng nghiệp vụ, khỏi bắt khách đọc mã lần hai
      setActiveOtp(params.otp ? { id: params.otp, purpose } : null);
      if (selectedReason === "CONCESSION") router.push("/concession");
      else if (forReplace && res.cards?.some((c) => c.status === "ACTIVE")) router.push("/replace-card");
      else router.push("/customer");
    } catch (err) {
      fail(err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleQrScanned = (raw: string) => {
    if (!online || busyRef.current) return;
    if (!qrGateRef.current(raw, Date.now(), busyRef.current)) return;
    void doLookup({ qr: raw });
  };

  const sendOtp = async (phone: string) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      Keyboard.dismiss(); // ô nhập mã nằm dưới, bàn phím đang che
      const ch = await api.requestCounterOtp({ phone, purpose });
      setChallengeId(ch.challenge_id);
      setOtpCode("");
      setStage("otp");
      if (__DEV__ && ch.dev_otp) setInfo(`Mã OTP môi trường thử: ${ch.dev_otp}`);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const search = async () => {
    if (busy || !online) return;
    const value = input.trim();
    if (selectedReason === "COMPLAINT" && isUuid(value)) return doLookup({ complaint_id: value });
    if (!isValidPhone(value)) {
      setError("Nhập đúng số điện thoại, hoặc chạm thẻ NFC của khách.");
      return;
    }
    // Nạp tiền bằng số điện thoại không cần OTP, chỉ hiện tên rút gọn
    if (selectedReason === "TOPUP") return doLookup({ phone: value });
    return sendOtp(value);
  };

  const confirmOtp = async () => {
    if (busy || !challengeId || otpCode.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await api.verifyCounterOtp({ challenge_id: challengeId, otp_code: otpCode });
    } catch (err) {
      fail(err);
      setBusy(false);
      return;
    }
    await doLookup({ phone: input.trim(), otp: challengeId });
  };

  if (stage === "self") {
    return (
      <CounterShell
        title="Đây là tài khoản của bạn"
        footer={
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Chọn khách khác" onPress={() => router.replace("/home")} />
          </View>
        }
      >
        <View style={styles.self}>
          <Icon name="lock" size={40} color={alerts.chan.fg} />
          <Txt weight="bold" size={22} color={alerts.chan.fg}>
            Không thao tác được trên ví, thẻ của chính mình
          </Txt>
          <Txt size={15} color={colors.muc}>
            Quy tắc này áp dụng cho mọi nhân viên, để không ai tự kiểm soát việc của mình.
          </Txt>
        </View>
        <Txt weight="bold" size={16} color={colors.muc}>
          Bạn có thể
        </Txt>
        <TipRow icon="phone" text="Nhờ thu ngân khác phục vụ." />
        <TipRow icon="ticket" text="Tự nạp tiền, xem lịch sử trên App Hành khách." />
      </CounterShell>
    );
  }

  if (stage === "otp") {
    return (
      <CounterShell
        title="Xác nhận đúng khách"
        subtitle={input.trim()}
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Gửi lại mã" disabled={busy || !online} onPress={() => void sendOtp(input.trim())} />
            </View>
            <View style={{ flex: 1.6 }}>
              <Button
                label="Xác nhận, mở khách"
                loading={busy}
                disabled={!online || busy || otpCode.length !== 6}
                onPress={() => void confirmOtp()}
              />
            </View>
          </>
        }
      >
        <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
          {info ? <Alert title={info} /> : null}
          {error ? <Alert tone="chan" title="Không xác nhận được OTP" message={error} /> : null}
          <OtpInput
            value={otpCode}
            onChange={(v) => {
              setOtpCode(v);
              setError(null);
            }}
          />
          <GlassPanel style={styles.why}>
            <View style={styles.whyHead}>
              <Icon name="lock" size={20} color={colors.vangDong} />
              <Txt weight="bold" size={16} color={colors.vangDong}>
                Vì sao cần mã
              </Txt>
            </View>
            <CheckLine text="Khách không có thẻ hay QR nên phải chứng minh số điện thoại là của mình." />
            <CheckLine text={`Mã gửi tới ${input.trim()}, chỉ dùng một lần và có thời hạn.`} />
            <CheckLine text="Sai mã nhiều lần thì phải gửi mã mới." />
          </GlassPanel>
        </ScrollView>
      </CounterShell>
    );
  }

  return (
    <CounterShell
      title={`Tìm khách: ${forReplace ? "Đổi thẻ lỗi" : LOOKUP_REASON_LABELS[selectedReason]}`}
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Đổi lý do" onPress={() => router.replace("/home")} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Tìm" loading={busy} disabled={!online || busy} onPress={() => void search()} />
          </View>
        </>
      }
    >
      {error ? <Alert tone="chan" title="Không tìm thấy khách" message={error} /> : null}

      <ScrollView contentContainerStyle={styles.columns} keyboardShouldPersistTaps="handled">
        <View style={styles.col}>
          <NfcPanel
            title="Chạm thẻ NFC của khách"
            hint="Thẻ áp mặt sau máy"
            disabled={!online || busy}
            onCard={(uid) => void doLookup({ card_uid: uid })}
          />
          <QrScanner disabled={!online || busy} onQr={handleQrScanned} />
          {__DEV__ ? (
            <View style={{ gap: 8 }}>
              <TextInput label="Mã thẻ NFC (chỉ bản dev)" value={devUid} onChangeText={setDevUid} autoCapitalize="characters" />
              <Button
                compact
                variant="outline"
                label="Tra cứu mã thẻ"
                disabled={!online || busy || !devUid.trim()}
                onPress={() => void doLookup({ card_uid: devUid.trim() })}
              />
            </View>
          ) : null}
        </View>

        <View style={styles.col}>
          <TextInput
            label={selectedReason === "COMPLAINT" ? "Hoặc số điện thoại, mã khiếu nại" : "Hoặc số điện thoại"}
            value={input}
            onChangeText={(v) => {
              setInput(v);
              setError(null);
            }}
            keyboardType={selectedReason === "COMPLAINT" ? "default" : "phone-pad"}
            autoCapitalize="none"
          />
          <NumPad
            showTripleZero={false}
            disabled={busy}
            onKey={(k) => {
              setInput((cur) => appendPhoneKey(cur, k, 12));
              setError(null);
            }}
          />
        </View>
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: "row", gap: 22, alignItems: "flex-start" },
  col: { flex: 1, gap: 12 },
  self: { gap: 8, padding: 26, borderRadius: 26, backgroundColor: alerts.chan.bg },
  why: { gap: 10, padding: 22 },
  whyHead: { flexDirection: "row", alignItems: "center", gap: 8 },
});
