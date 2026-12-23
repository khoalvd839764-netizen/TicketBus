import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatVnd } from "../lib/counterLogic";
import { readNfcUid } from "../lib/nfc";

/** W3: Đổi thẻ lỗi miễn phí (không ghi bút toán tiền, chuyển cọc sang thẻ mới). */
export default function ReplaceCardScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer, activeCardUid, replaceCardIdem } = useCounterApi();

  const cards = activeCustomer?.cards ?? [];
  const targetCard =
    cards.find((c) => activeCardUid && c.uid === activeCardUid) ??
    cards.find((c) => c.status === "ACTIVE");

  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [otpVerified, setOtpVerified] = useState(false);
  const [reason, setReason] = useState("");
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
      const ch = await api.requestCounterOtp({ phone: activeCustomer.phone, purpose: "REPLACE_CARD" });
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

  const submitReplace = async () => {
    if (!challengeId || !otpVerified) {
      setError("Cần xác nhận OTP của khách trước khi đổi thẻ.");
      return;
    }
    if (!reason.trim()) {
      setError("Bắt buộc ghi rõ lý do lỗi thẻ.");
      return;
    }
    if (!newCardUid.trim()) {
      setError("Chưa đọc được mã thẻ mới.");
      return;
    }
    setBusy(true);
    setError(null);
    const sig = `replace:${targetCard.id}:${newCardUid.trim()}:${reason.trim()}`;
    const idemKey = replaceCardIdem.getOrCreate(sig);
    try {
      const res = await api.replaceCounterCard(
        targetCard.id,
        { new_card_uid: newCardUid.trim(), otp_challenge_id: challengeId, reason: reason.trim() },
        idemKey,
      );
      replaceCardIdem.clear();
      setDoneMsg(
        `Đã đổi sang thẻ ${res.new_card_uid} miễn phí (chuyển cọc ${formatVnd(res.deposit_amount)}, không ghi bút toán tiền).`,
      );
    } catch (err) {
      replaceCardIdem.clear();
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title="Đổi thẻ lỗi"
      subtitle={`${activeCustomer.short_name}, thẻ cũ cuối ${targetCard.uid.slice(-4)} · Miễn phí, giữ cọc cũ`}
      footer={
        doneMsg ? (
          <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Hủy" disabled={busy} onPress={() => router.back()} />
            </View>
            <View style={{ flex: 1.5 }}>
              <Button
                label="Đổi thẻ"
                loading={busy}
                disabled={!online || busy || !otpVerified || !reason.trim() || !newCardUid.trim()}
                onPress={() => void submitReplace()}
              />
            </View>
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
              label={challengeId ? "Gửi lại OTP đổi thẻ" : "Gửi OTP đổi thẻ"}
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

        <TextInput
          label="Ghi chú lỗi thẻ (bắt buộc)"
          value={reason}
          onChangeText={(v) => {
            setReason(v);
            setError(null);
          }}
        />

        <GlassPanel style={{ alignItems: "center", justifyContent: "center", padding: 26, gap: 12 }}>
          <Icon name="nfc" size={38} color={colors.vangDong} />
          <Txt weight="bold" size={20} color={colors.trangNga}>
            {newCardUid ? `Đã đọc thẻ mới: ${newCardUid}` : "Chạm thẻ mới vào máy"}
          </Txt>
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
        </GlassPanel>

        {__DEV__ ? (
          <TextInput
            label="Mã thẻ mới (chỉ bản dev)"
            value={newCardUid}
            onChangeText={setNewCardUid}
            autoCapitalize="characters"
          />
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}
