import React, { useEffect, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterIssueQuoteResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NfcPanel } from "../features/common/NfcPanel";
import { OtpInput } from "../features/common/OtpInput";
import { Chip, Row, Stepper } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import {
  formatCounterError,
  formatVnd,
  isMoneyActionEnabled,
  isOtpDead,
  isValidPhone,
  maskPhone,
  parseVndInput,
} from "../lib/counterLogic";
import { describeResult, type ResultSummary } from "../lib/moneyOps";

/** W1: làm thẻ mới (số điện thoại, thu tiền, chạm thẻ). */
export default function IssueCardScreen() {
  const router = useRouter();
  const { api, online, shift, runMoney } = useCounterApi();

  const [step, setStep] = useState(0);
  const [phone, setPhone] = useState("");
  const [managedBy, setManagedBy] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [verified, setVerified] = useState(false);
  const [topup, setTopup] = useState(0);
  const [custom, setCustom] = useState(false);
  const [quote, setQuote] = useState<CounterIssueQuoteResponse | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [cardUid, setCardUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [done, setDone] = useState<ResultSummary | null>(null);

  useEffect(() => {
    if (step !== 1) return;
    let live = true;
    setQuote(null);
    setQuoteError(null);
    const timer = setTimeout(() => {
      api
        .getCounterIssueQuote(topup)
        .then((res) => live && setQuote(res))
        .catch((err) => live && setQuoteError(formatCounterError(err)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [api, step, topup]);

  if (!shift) return <Redirect href="/open-shift" />;

  const resetOtp = () => {
    setChallengeId(null);
    setOtpCode("");
    setVerified(false);
  };

  const sendOtp = async () => {
    if (!isValidPhone(phone)) {
      setError("Nhập đúng số điện thoại khách hàng.");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      Keyboard.dismiss(); // ô nhập mã nằm dưới, bàn phím đang che
      const ch = await api.requestCounterOtp({ phone: phone.trim(), purpose: "CARD_ISSUE" });
      setChallengeId(ch.challenge_id);
      setOtpCode("");
      if (__DEV__ && ch.dev_otp) setInfo(`Mã OTP môi trường thử: ${ch.dev_otp}`);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmOtp = async () => {
    if (!challengeId || otpCode.length !== 6) return;
    setBusy(true);
    setError(null);
    try {
      await api.verifyCounterOtp({ challenge_id: challengeId, otp_code: otpCode });
      setVerified(true);
      setInfo(null);
      setStep(1);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const canIssue = isMoneyActionEnabled(online, true, busy) && verified && Boolean(cardUid.trim());

  const submit = async () => {
    if (!canIssue || !challengeId) return;
    setBusy(true);
    setError(null);
    const outcome = await runMoney(`Làm thẻ mới cho ${maskPhone(phone)}`, {
      kind: "ISSUE",
      body: {
        phone: phone.trim(),
        otp_challenge_id: challengeId,
        card_uid: cardUid.trim(),
        initial_topup: topup,
        managed_by_phone: managedBy.trim() || undefined,
      },
    });
    if (outcome.status === "done") setDone(describeResult("ISSUE", outcome.result));
    else if (outcome.status === "failed") {
      setError(formatCounterError(outcome.error));
      if (isOtpDead(outcome.error)) {
        resetOtp();
        setStep(0);
      }
    }
    setBusy(false);
  };

  const back = () => (step === 0 ? router.replace("/home") : setStep(step - 1));

  return (
    <CounterShell
      title="Làm thẻ mới"
      footer={
        done ? (
          <View style={{ flex: 1 }}>
            <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
          </View>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" disabled={busy} onPress={back} />
            </View>
            <View style={{ flex: 3 }}>
              {step === 0 ? (
                verified ? (
                  <Button label="Sang bước 2: Thu tiền" onPress={() => setStep(1)} />
                ) : (
                  <Button
                    label={challengeId ? "Xác nhận OTP" : "Gửi OTP"}
                    loading={busy}
                    disabled={!online || busy || (challengeId !== null && otpCode.length !== 6)}
                    onPress={() => void (challengeId ? confirmOtp() : sendOtp())}
                  />
                )
              ) : step === 1 ? (
                <Button
                  label={quote ? `Đã thu ${formatVnd(quote.total_due)}, sang bước 3` : "Đang lấy số phải thu…"}
                  disabled={!online || !quote}
                  onPress={() => setStep(2)}
                />
              ) : (
                <Button label="Hoàn tất làm thẻ" loading={busy} disabled={!canIssue} onPress={() => void submit()} />
              )}
            </View>
          </>
        )
      }
    >
      {done ? (
        <Alert title={done.title} message={done.lines.join(". ")} />
      ) : (
        <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
          <Stepper steps={["Số điện thoại", "Thu tiền", "Chạm thẻ mới"]} current={step} />
          {info ? <Alert title={info} /> : null}
          {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}

          {step === 0 ? (
            <View style={{ gap: 12 }}>
              <TextInput
                label="Số điện thoại chủ thẻ"
                value={phone}
                onChangeText={(v) => {
                  setPhone(v);
                  resetOtp();
                }}
                keyboardType="phone-pad"
              />
              <TextInput
                label="Số điện thoại người quản lý hộ (tùy chọn)"
                value={managedBy}
                onChangeText={setManagedBy}
                keyboardType="phone-pad"
              />
              {challengeId && !verified ? <OtpInput value={otpCode} onChange={setOtpCode} /> : null}
              {challengeId && !verified ? (
                <Button compact variant="soft" label="Gửi lại mã" disabled={busy || !online} onPress={() => void sendOtp()} />
              ) : null}
            </View>
          ) : null}

          {step === 1 ? (
            <View style={styles.columns}>
              <View style={{ flex: 1.35, gap: 12 }}>
                <Row label="Khách" value={maskPhone(phone)} />
                <Row label="Người quản lý hộ" value={managedBy.trim() ? maskPhone(managedBy) : "Không"} />
                <Row label="Tiền cọc thẻ" value={quote ? formatVnd(quote.deposit_amount) : "…"} />
                <Txt size={13} color={colors.chuPhu}>
                  Nạp ban đầu
                </Txt>
                <View style={styles.chips}>
                  <Chip
                    label="Không nạp"
                    active={!custom && topup === 0}
                    onPress={() => {
                      setCustom(false);
                      setTopup(0);
                    }}
                  />
                  {(quote?.topup_options ?? (topup && !custom ? [topup] : [])).map((v) => (
                    <Chip
                      key={v}
                      label={formatVnd(v)}
                      active={!custom && topup === v}
                      onPress={() => {
                        setCustom(false);
                        setTopup(v);
                      }}
                    />
                  ))}
                  <Chip label="Số khác" active={custom} onPress={() => setCustom(true)} />
                </View>
                {custom ? (
                  <TextInput
                    label="Số tiền nạp (đ)"
                    value={topup ? formatVnd(topup).slice(0, -1) : ""}
                    onChangeText={(v) => setTopup(parseVndInput(v.replace(/\D/g, "").slice(0, 8)))}
                    keyboardType="number-pad"
                  />
                ) : null}
                {quoteError ? <Alert tone="chan" title="Chưa tính được số phải thu" message={quoteError} /> : null}
              </View>
              <GlassPanel style={styles.due}>
                <Txt size={14} color={colors.trangNga}>
                  Phải thu
                </Txt>
                <Txt weight="number" size={38} color={colors.vangDong}>
                  {quote ? formatVnd(quote.total_due) : "…"}
                </Txt>
                <Txt size={13} color={colors.trangNga}>
                  Cọc được hoàn khi trả thẻ còn nguyên
                </Txt>
              </GlassPanel>
            </View>
          ) : null}

          {step === 2 ? (
            <View style={{ gap: 12 }}>
              <NfcPanel title="Chạm thẻ mới vào máy" cardUid={cardUid} disabled={busy} onCard={setCardUid} />
              {__DEV__ ? (
                <TextInput label="Mã thẻ mới (chỉ bản dev)" value={cardUid} onChangeText={setCardUid} autoCapitalize="characters" />
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      )}
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: "row", gap: 24 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  due: { flex: 1, justifyContent: "center", gap: 12, padding: 24, minHeight: 260 },
});
