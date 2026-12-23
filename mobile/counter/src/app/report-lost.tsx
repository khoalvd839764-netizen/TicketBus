import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatVnd, isMoneyActionEnabled, maskPhone } from "../lib/counterLogic";
import { readNfcUid } from "../lib/nfc";

/** W2: Báo mất thẻ (OTP REPORT_LOST) và tùy chọn làm lại thẻ mới. */
export default function ReportLostScreen() {
  const router = useRouter();
  const { api, online, shift, setShift, activeCustomer, activeCardUid, reissueCardIdem } = useCounterApi();

  const cards = activeCustomer?.cards ?? [];
  const targetCard =
    cards.find((c) => activeCardUid && c.uid === activeCardUid) ??
    cards.find((c) => c.status === "ACTIVE") ??
    cards.find((c) => c.status === "LOCKED");

  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [locked, setLocked] = useState(targetCard?.status === "LOCKED");
  const [newCardUid, setNewCardUid] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer || !targetCard) return <Redirect href="/customer" />;

  const requestOtp = async () => {
    if (!activeCustomer.phone) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const ch = await api.requestCounterOtp({ phone: activeCustomer.phone, purpose: "REPORT_LOST" });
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
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const lockCard = async () => {
    if (!challengeId || !otpVerified) return;
    setBusy(true);
    setError(null);
    try {
      await api.reportLostCounterCard(targetCard.id, { otp_challenge_id: challengeId });
      setLocked(true);
      setInfo("Đã khóa thẻ báo mất và đưa vào danh sách chặn.");
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const reissue = async () => {
    if (!challengeId || !otpVerified || !newCardUid.trim()) {
      setError("Cần OTP đã xác nhận và mã thẻ mới.");
      return;
    }
    setBusy(true);
    setError(null);
    const sig = `reissue:${targetCard.id}:${newCardUid.trim()}`;
    const idemKey = reissueCardIdem.getOrCreate(sig);
    try {
      const res = await api.reissueCounterCard(
        targetCard.id,
        { new_card_uid: newCardUid.trim(), otp_challenge_id: challengeId },
        idemKey,
      );
      reissueCardIdem.clear();
      if (typeof res.shift_cash === "number") setShift({ ...shift, cash_collected: res.shift_cash });
      setDoneMsg(`Đã làm lại thẻ mới ${res.new_card_uid}. Tiền cọc server thu: ${formatVnd(res.deposit_amount)}.`);
    } catch (err) {
      reissueCardIdem.clear();
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title={`Báo mất thẻ ${targetCard.uid.slice(-4)}`}
      subtitle={`${activeCustomer.short_name}, ${maskPhone(activeCustomer.phone)}`}
      footer={
        doneMsg ? (
          <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" disabled={busy} onPress={() => router.back()} />
            </View>
            {!locked ? (
              <View style={{ flex: 1.5 }}>
                <Button
                  label="Chỉ khóa thẻ"
                  loading={busy}
                  disabled={!online || busy || !otpVerified}
                  onPress={() => void lockCard()}
                />
              </View>
            ) : (
              <View style={{ flex: 1.5 }}>
                <Button
                  label="Làm lại thẻ mới"
                  loading={busy}
                  disabled={!isMoneyActionEnabled(online, Boolean(shift), busy) || !otpVerified || !newCardUid.trim()}
                  onPress={() => void reissue()}
                />
              </View>
            )}
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }}>
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
        {doneMsg ? <Alert tone="nhac" title="Thành công" message={doneMsg} /> : null}

        {!otpVerified ? (
          <View style={{ gap: 10 }}>
            <Button
              variant="outline"
              label={challengeId ? "Gửi lại OTP báo mất" : "Gửi OTP báo mất"}
              disabled={busy || !online}
              onPress={() => void requestOtp()}
            />
            {challengeId ? (
              <>
                <TextInput
                  label="Mã OTP (6 chữ số)"
                  value={otpCode}
                  onChangeText={(v) => setOtpCode(v.replace(/\D/g, "").slice(0, 6))}
                  keyboardType="number-pad"
                  maxLength={6}
                />
                <Button
                  label="Xác nhận OTP"
                  loading={busy}
                  disabled={busy || otpCode.length !== 6}
                  onPress={() => void verifyOtp()}
                />
              </>
            ) : null}
          </View>
        ) : null}

        <GlassPanel style={{ padding: 22, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name="lock" size={20} color={colors.vangDong} />
            <Txt weight="bold" size={16} color={colors.vangDong}>
              Sau khi khóa
            </Txt>
          </View>
          <Txt size={14} color={colors.trangNga}>
            • Thẻ cũ bị từ chối trên mọi xe có mạng ngay lập tức.
          </Txt>
          <Txt size={14} color={colors.trangNga}>
            • Số dư ví, ưu đãi và vé kỳ vẫn giữ nguyên trong tài khoản.
          </Txt>
          <Txt size={14} color={colors.trangNga}>
            • Mỗi thẻ báo mất chỉ làm lại một lần, tiền cọc theo cấu hình server.
          </Txt>
        </GlassPanel>

        {locked && otpVerified && !doneMsg ? (
          <View style={{ gap: 10 }}>
            <Button
              variant="accent"
              label="Đọc thẻ mới NFC"
              disabled={busy}
              onPress={async () => {
                const tag = await readNfcUid();
                if (tag) setNewCardUid(tag.uid);
                else setError("Không đọc được NFC; nhập mã thẻ ở bản dev.");
              }}
            />
            {__DEV__ ? (
              <TextInput
                label="Mã thẻ mới (chỉ bản dev)"
                value={newCardUid}
                onChangeText={setNewCardUid}
                autoCapitalize="characters"
              />
            ) : null}
          </View>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}
