import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import {
  formatCounterError,
  formatVnd,
  isAmbiguousNetworkError,
  isMoneyActionEnabled,
  isValidPhone,
  parseVndInput,
} from "../lib/counterLogic";
import { readNfcUid } from "../lib/nfc";

/** W1: Làm thẻ mới (3 bước: SĐT + OTP -> Nạp ban đầu -> Chạm thẻ mới). */
export default function IssueCardScreen() {
  const router = useRouter();
  const { api, online, shift, setShift, issueCardIdem } = useCounterApi();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [phone, setPhone] = useState("");
  const [managedByPhone, setManagedByPhone] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [initialTopupRaw, setInitialTopupRaw] = useState("0");
  const [cardUid, setCardUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  if (!shift) return <Redirect href="/open-shift" />;

  const initialTopup = parseVndInput(initialTopupRaw);

  const requestOtp = async () => {
    if (!isValidPhone(phone)) {
      setError("Nhập đúng số điện thoại khách hàng.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const ch = await api.requestCounterOtp({ phone: phone.trim(), purpose: "CARD_ISSUE" });
      setChallengeId(ch.challenge_id);
      if (__DEV__ && ch.dev_otp) setInfo(`Mã OTP môi trường thử: ${ch.dev_otp}`);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (!challengeId || otpCode.length !== 6) {
      setError("Nhập đủ 6 chữ số OTP.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.verifyCounterOtp({ challenge_id: challengeId, otp_code: otpCode });
      setOtpVerified(true);
      setStep(2);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const tapNewCard = async () => {
    setError(null);
    const res = await readNfcUid();
    if (!res) {
      setError("Không đọc được thẻ NFC trên thiết bị này. Có thể nhập mã thẻ ở bản dev.");
      return;
    }
    setCardUid(res.uid);
  };

  const submitIssue = async () => {
    if (!challengeId || !cardUid.trim()) {
      setError("Cần OTP đã xác nhận và mã thẻ NFC mới.");
      return;
    }
    setBusy(true);
    setError(null);
    const sig = `issue:${phone.trim()}:${cardUid.trim()}:${initialTopup}`;
    const idemKey = issueCardIdem.getOrCreate(sig);
    try {
      const res = await api.issueCounterCard(
        {
          phone: phone.trim(),
          otp_challenge_id: challengeId,
          card_uid: cardUid.trim(),
          initial_topup: initialTopup,
          managed_by_phone: managedByPhone.trim() || undefined,
        },
        idemKey,
      );
      issueCardIdem.clear();
      setUncertain(false);
      if (typeof res.shift_cash === "number") {
        setShift({ ...shift, cash_collected: res.shift_cash });
      }
      setDoneMsg(
        `Đã làm thẻ ${res.card_uid}. Tiền cọc server thu: ${formatVnd(res.deposit_amount)}, nạp ban đầu: ${formatVnd(res.initial_topup ?? initialTopup)}.`,
      );
    } catch (err) {
      if (isAmbiguousNetworkError(err)) {
        setUncertain(true);
        setError("Chưa rõ kết quả do mất mạng. Bấm kiểm tra lại (không thu tiền lần hai).");
      } else {
        issueCardIdem.clear();
        setUncertain(false);
        setError(formatCounterError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title="Làm thẻ mới"
      subtitle={`Bước ${step}/3 · Tiền cọc lấy theo chính sách server khi hoàn tất`}
      footer={
        doneMsg ? (
          <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
        ) : step === 1 ? (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" onPress={() => router.replace("/home")} />
            </View>
            <View style={{ flex: 1.5 }}>
              <Button
                label={challengeId ? "Xác nhận OTP" : "Gửi OTP"}
                loading={busy}
                disabled={!online || busy}
                onPress={() => void (challengeId ? verifyOtp() : requestOtp())}
              />
            </View>
          </>
        ) : step === 2 ? (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" onPress={() => setStep(1)} />
            </View>
            <View style={{ flex: 1.5 }}>
              <Button label="Sang bước 3: Chạm thẻ" disabled={!otpVerified} onPress={() => setStep(3)} />
            </View>
          </>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" disabled={busy} onPress={() => setStep(2)} />
            </View>
            <View style={{ flex: 1.6 }}>
              <Button
                label={uncertain ? "Kiểm tra lại kết quả" : "Hoàn tất làm thẻ"}
                loading={busy}
                disabled={uncertain ? busy || !online : !isMoneyActionEnabled(online, Boolean(shift), busy) || !cardUid.trim()}
                onPress={() => void submitIssue()}
              />
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }}>
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone={uncertain ? "nhac" : "chan"} title={uncertain ? "Đang kiểm tra" : "Lỗi"} message={error} /> : null}
        {doneMsg ? <Alert tone="nhac" title="Thành công" message={doneMsg} /> : null}

        {step === 1 ? (
          <View style={{ gap: 12 }}>
            <TextInput
              label="Số điện thoại chủ thẻ"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />
            <TextInput
              label="Số điện thoại người quản lý hộ (tuỳ chọn)"
              value={managedByPhone}
              onChangeText={setManagedByPhone}
              keyboardType="phone-pad"
            />
            {challengeId ? (
              <TextInput
                label="Mã OTP (6 chữ số)"
                value={otpCode}
                onChangeText={(v) => setOtpCode(v.replace(/\D/g, "").slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
              />
            ) : null}
          </View>
        ) : null}

        {step === 2 ? (
          <View style={{ gap: 12 }}>
            <TextInput
              label="Nạp ban đầu (đ, nhập 0 nếu không nạp thêm)"
              value={initialTopupRaw}
              onChangeText={(v) => setInitialTopupRaw(v.replace(/\D/g, ""))}
              keyboardType="number-pad"
            />
            <GlassPanel style={{ padding: 22, gap: 6 }}>
              <Txt size={14} color={colors.trangNga} style={{ opacity: 0.85 }}>
                Nạp ban đầu
              </Txt>
              <Txt weight="number" size={34} color={colors.vangDong}>
                {formatVnd(initialTopup)}
              </Txt>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.85 }}>
                Tiền cọc thẻ sẽ được server tính theo cấu hình hiện hành và trừ nợ trước nếu có.
              </Txt>
            </GlassPanel>
          </View>
        ) : null}

        {step === 3 ? (
          <View style={{ gap: 14 }}>
            <GlassPanel style={styles.tapBox}>
              <Icon name="nfc" size={40} color={colors.vangDong} />
              <Txt weight="bold" size={22} color={colors.trangNga}>
                {cardUid ? `Đã đọc thẻ: ${cardUid}` : "Chạm thẻ trắng mới vào máy"}
              </Txt>
              <Button variant="accent" label="Đọc thẻ NFC" disabled={busy} onPress={() => void tapNewCard()} />
            </GlassPanel>
            {__DEV__ ? (
              <TextInput
                label="Mã thẻ mới (chỉ bản dev)"
                value={cardUid}
                onChangeText={setCardUid}
                autoCapitalize="characters"
              />
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  tapBox: { alignItems: "center", justifyContent: "center", padding: 28, gap: 12 },
});
