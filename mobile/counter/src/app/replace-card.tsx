import React, { useEffect, useState } from "react";
import { Keyboard, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { Alert, Button, TextInput } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NfcPanel } from "../features/common/NfcPanel";
import { OtpInput } from "../features/common/OtpInput";
import { ChoiceCard } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatVnd, isMoneyActionEnabled, isOtpDead } from "../lib/counterLogic";
import { describeResult, type ResultSummary } from "../lib/moneyOps";

/** W3: đổi thẻ lỗi miễn phí; thẻ do khách làm hỏng thì chuyển sang làm thẻ mới có cọc. */
export default function ReplaceCardScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer, activeCardUid, activeOtp, setActiveOtp, runMoney } = useCounterApi();

  const cards = activeCustomer?.cards ?? [];
  const target =
    cards.find((c) => activeCardUid && c.uid === activeCardUid && c.status === "ACTIVE") ??
    cards.find((c) => c.status === "ACTIVE");
  const verifiedId = activeOtp?.purpose === "REPLACE_CARD" ? activeOtp.id : null;

  const [byCustomer, setByCustomer] = useState(false);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [reason, setReason] = useState("");
  const [newCardUid, setNewCardUid] = useState("");
  const [deposit, setDeposit] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [done, setDone] = useState<ResultSummary | null>(null);

  useEffect(() => {
    api
      .getCounterIssueQuote(0)
      .then((q) => setDeposit(q.deposit_amount))
      .catch(() => undefined);
  }, [api]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer || activeCustomer.limited_view || !target) return <Redirect href="/customer" />;

  const otpReady = Boolean(verifiedId) || (Boolean(challengeId) && otpCode.length === 6);
  const canReplace =
    isMoneyActionEnabled(online, true, busy) && otpReady && Boolean(reason.trim()) && Boolean(newCardUid.trim());

  const sendOtp = async () => {
    if (!activeCustomer.phone) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      Keyboard.dismiss(); // ô nhập mã nằm dưới, bàn phím đang che
      const ch = await api.requestCounterOtp({ phone: activeCustomer.phone, purpose: "REPLACE_CARD" });
      setChallengeId(ch.challenge_id);
      setOtpCode("");
      if (__DEV__ && ch.dev_otp) setInfo(`Mã OTP môi trường thử: ${ch.dev_otp}`);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!canReplace) return;
    setBusy(true);
    setError(null);
    let otpId = verifiedId;
    if (!otpId) {
      try {
        await api.verifyCounterOtp({ challenge_id: challengeId as string, otp_code: otpCode });
        otpId = challengeId as string;
        setActiveOtp({ id: otpId, purpose: "REPLACE_CARD" });
      } catch (err) {
        setError(formatCounterError(err));
        setBusy(false);
        return;
      }
    }
    const outcome = await runMoney(`Đổi thẻ lỗi ${target.uid.slice(-4)}`, {
      kind: "REPLACE",
      cardId: target.id,
      body: { new_card_uid: newCardUid.trim(), otp_challenge_id: otpId, reason: reason.trim() },
    });
    if (outcome.status === "done") setDone(describeResult("REPLACE", outcome.result));
    else if (outcome.status === "failed") {
      setError(formatCounterError(outcome.error));
      if (isOtpDead(outcome.error)) {
        setActiveOtp(null);
        setChallengeId(null);
        setOtpCode("");
      }
    }
    setBusy(false);
  };

  const depositText = deposit === null ? "cọc theo quy định" : `cọc ${formatVnd(deposit)}`;

  return (
    <CounterShell
      title="Đổi thẻ lỗi"
      subtitle={`${activeCustomer.short_name}, thẻ cũ số cuối ${target.uid.slice(-4)}`}
      footer={
        done ? (
          <View style={{ flex: 1 }}>
            <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
          </View>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Hủy" disabled={busy} onPress={() => router.back()} />
            </View>
            <View style={{ flex: 3 }}>
              {byCustomer ? (
                <Button label="Làm thẻ mới, thu cọc" onPress={() => router.replace("/report-lost")} />
              ) : (
                <Button label="Đổi thẻ" loading={busy} disabled={!canReplace} onPress={() => void submit()} />
              )}
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
        {done ? (
          <Alert title={done.title} message={done.lines.join(". ")} />
        ) : (
          <>
            <View style={styles.choices}>
              <ChoiceCard title="Lỗi thẻ, không do khách" sub="Miễn phí, giữ cọc cũ" active={!byCustomer} onPress={() => setByCustomer(false)} />
              <ChoiceCard
                title="Khách làm nứt, cong"
                sub={`Phải làm thẻ mới, thu ${depositText}`}
                active={byCustomer}
                onPress={() => setByCustomer(true)}
              />
            </View>
            {!byCustomer ? (
              <>
                {verifiedId ? null : challengeId ? (
                  <>
                    <OtpInput value={otpCode} onChange={setOtpCode} />
                    <Button compact variant="soft" label="Gửi lại mã" disabled={busy || !online} onPress={() => void sendOtp()} />
                  </>
                ) : (
                  <Button variant="outline" label="Gửi mã OTP tới số của khách" disabled={busy || !online} onPress={() => void sendOtp()} />
                )}
                <TextInput
                  label="Ghi chú, bắt buộc"
                  value={reason}
                  onChangeText={(v) => {
                    setReason(v);
                    setError(null);
                  }}
                />
                <NfcPanel title="Chạm thẻ mới vào máy" cardUid={newCardUid} disabled={busy} onCard={setNewCardUid} />
                {__DEV__ ? (
                  <TextInput label="Mã thẻ mới (chỉ bản dev)" value={newCardUid} onChangeText={setNewCardUid} autoCapitalize="characters" />
                ) : null}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: "row", gap: 12 },
});
