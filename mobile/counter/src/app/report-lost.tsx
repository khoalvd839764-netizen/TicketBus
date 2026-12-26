import React, { useEffect, useState } from "react";
import { Keyboard, ScrollView, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NfcPanel } from "../features/common/NfcPanel";
import { OtpInput } from "../features/common/OtpInput";
import { CheckLine } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatVnd, isMoneyActionEnabled, isOtpDead, maskPhone } from "../lib/counterLogic";
import { describeResult, type ResultSummary } from "../lib/moneyOps";

/** W2: báo mất (OTP REPORT_LOST), khóa thẻ và làm lại thẻ mới. */
export default function ReportLostScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer, activeCardUid, activeOtp, setActiveOtp, setActiveCustomer, runMoney } =
    useCounterApi();

  const cards = activeCustomer?.cards ?? [];
  // Chốt thẻ lúc mở màn: khóa xong danh sách đổi trạng thái vẫn là thẻ đó
  const [targetId] = useState(
    () =>
      (
        cards.find((c) => activeCardUid && c.uid === activeCardUid && (c.status === "ACTIVE" || c.status === "LOCKED")) ??
        cards.find((c) => c.status === "ACTIVE") ??
        cards.find((c) => c.status === "LOCKED")
      )?.id,
  );
  const target = cards.find((c) => c.id === targetId);
  const verifiedId = activeOtp?.purpose === "REPORT_LOST" ? activeOtp.id : null;

  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [verifyMode, setVerifyMode] = useState<"otp" | "cccd">("otp");
  const [cccdNumber, setCccdNumber] = useState("");
  const [tapping, setTapping] = useState(false);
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

  const locked = target.status === "LOCKED";
  const cccdReady = verifyMode === "cccd" && /^\d{12}$/.test(cccdNumber.trim());
  const otpReady = cccdReady || Boolean(verifiedId) || (Boolean(challengeId) && otpCode.length === 6);

  // Làm thẻ mới bắt buộc OTP: chế độ CCCD chỉ đi tiếp khi mã đã xác nhận từ trước
  const reissueReady = verifyMode === "otp" ? otpReady : Boolean(verifiedId);

  const sendOtp = async () => {
    if (!activeCustomer.phone) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      Keyboard.dismiss(); // ô nhập mã nằm dưới, bàn phím đang che
      const ch = await api.requestCounterOtp({ phone: activeCustomer.phone, purpose: "REPORT_LOST" });
      setActiveOtp(null);
      setChallengeId(ch.challenge_id);
      setOtpCode("");
      if (__DEV__ && ch.dev_otp) setInfo(`Mã OTP môi trường thử: ${ch.dev_otp}`);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const failOtp = (err: unknown) => {
    setError(formatCounterError(err));
    if (isOtpDead(err)) {
      setActiveOtp(null);
      setChallengeId(null);
      setOtpCode("");
    }
  };

  /** Mã đã xác nhận (lúc tra cứu hoặc vừa nhập) dùng chung cho khóa và làm lại. */
  const ensureOtp = async (): Promise<string> => {
    if (verifiedId) return verifiedId;
    const id = challengeId as string;
    await api.verifyCounterOtp({ challenge_id: id, otp_code: otpCode });
    setActiveOtp({ id, purpose: "REPORT_LOST" });
    return id;
  };

  const lock = async (thenReissue: boolean) => {
    if (busy || !online || !otpReady || (thenReissue && !reissueReady)) return;
    setBusy(true);
    setError(null);
    try {
      // Đủ số CCCD thì khóa bằng CCCD; còn lại dùng OTP (xác nhận trước, dùng lại cho bước làm thẻ mới)
      const id = cccdReady ? null : await ensureOtp();
      if (!locked) {
        const res = await api.reportLostCounterCard(
          target.id,
          id ? { otp_challenge_id: id } : { cccd_number: cccdNumber.trim(), reason: "Đối chiếu CCCD gốc tại quầy" },
        );
        setActiveCustomer({
          ...activeCustomer,
          cards: cards.map((c) => (c.id === target.id ? { ...c, status: "LOCKED", locked_at: res.locked_at } : c)),
        });
      }
      setCccdNumber("");
      setInfo("Thẻ đã khóa và vào danh sách chặn.");
      if (thenReissue) setTapping(true);
    } catch (err) {
      failOtp(err);
    } finally {
      setBusy(false);
    }
  };

  const canReissue = isMoneyActionEnabled(online, true, busy) && Boolean(verifiedId) && Boolean(newCardUid.trim());

  const reissue = async () => {
    if (!canReissue || !verifiedId) return;
    setBusy(true);
    setError(null);
    const outcome = await runMoney(`Làm lại thẻ mất ${target.uid.slice(-4)}`, {
      kind: "REISSUE",
      cardId: target.id,
      body: { new_card_uid: newCardUid.trim(), otp_challenge_id: verifiedId },
    });
    if (outcome.status === "done") setDone(describeResult("REISSUE", outcome.result));
    else if (outcome.status === "failed") {
      failOtp(outcome.error);
      if (isOtpDead(outcome.error)) setTapping(false);
    }
    setBusy(false);
  };

  return (
    <CounterShell
      title={`Báo mất thẻ ${target.uid.slice(-4)}`}
      subtitle={`${activeCustomer.short_name}, ${maskPhone(activeCustomer.phone)}`}
      footer={
        done ? (
          <View style={{ flex: 1 }}>
            <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
          </View>
        ) : tapping ? (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" disabled={busy} onPress={() => setTapping(false)} />
            </View>
            <View style={{ flex: 1.6 }}>
              <Button
                label={deposit === null ? "Làm thẻ mới" : `Đã thu cọc ${formatVnd(deposit)}, làm thẻ mới`}
                loading={busy}
                disabled={!canReissue}
                onPress={() => void reissue()}
              />
            </View>
          </>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Quay lại" disabled={busy} onPress={() => router.back()} />
            </View>
            {!locked ? (
              <View style={{ flex: 1 }}>
                <Button variant="danger" label="Chỉ khóa thẻ" disabled={!online || busy || !otpReady} onPress={() => void lock(false)} />
              </View>
            ) : null}
            <View style={{ flex: 1.6 }}>
              <Button
                label={locked ? "Làm thẻ mới" : "Khóa và làm thẻ mới"}
                loading={busy}
                disabled={!online || busy || !reissueReady}
                onPress={() => void lock(true)}
              />
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
        {done ? <Alert title={done.title} message={done.lines.join(". ")} /> : null}

        {!done && tapping ? (
          <>
            <NfcPanel title="Chạm thẻ mới vào máy" cardUid={newCardUid} disabled={busy} onCard={setNewCardUid} />
            {__DEV__ ? (
              <TextInput label="Mã thẻ mới (chỉ bản dev)" value={newCardUid} onChangeText={setNewCardUid} autoCapitalize="characters" />
            ) : null}
          </>
        ) : null}

        {!done && !tapping ? (
          <>
            {verifyMode === "cccd" && !verifiedId ? (
              <Alert title="CCCD chỉ dùng để khóa thẻ. Làm thẻ mới phải chọn Xác thực OTP." />
            ) : null}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  variant={verifyMode === "otp" ? "primary" : "outline"}
                  label="Xác thực OTP"
                  onPress={() => {
                    setVerifyMode("otp");
                    setCccdNumber("");
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  variant={verifyMode === "cccd" ? "primary" : "outline"}
                  label="Xác thực CCCD (mất SIM)"
                  onPress={() => setVerifyMode("cccd")}
                />
              </View>
            </View>
            {verifyMode === "cccd" ? (
              <TextInput
                label="Số CCCD 12 số (đối chiếu bản gốc tại quầy)"
                placeholder="0790xxxxxxxx"
                value={cccdNumber}
                onChangeText={setCccdNumber}
                keyboardType="number-pad"
                maxLength={12}
              />
            ) : verifiedId ? (
              <Alert title="Đã xác nhận mã OTP của khách" message="Không cần gửi mã lần nữa." />
            ) : challengeId ? (
              <>
                <OtpInput value={otpCode} onChange={setOtpCode} />
                <Button compact variant="soft" label="Gửi lại mã" disabled={busy || !online} onPress={() => void sendOtp()} />
              </>
            ) : (
              <Button variant="outline" label="Gửi mã OTP tới số của khách" disabled={busy || !online} onPress={() => void sendOtp()} />
            )}
            <GlassPanel style={{ padding: 22, gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Icon name="lock" size={20} color={colors.vangDong} />
                <Txt weight="bold" size={16} color={colors.vangDong}>
                  Sau khi khóa
                </Txt>
              </View>
              <CheckLine text="Thẻ cũ bị từ chối trên mọi xe có mạng ngay lập tức." />
              <CheckLine text={`Số dư ${formatVnd(activeCustomer.balance ?? 0)}, ưu đãi và vé tháng vẫn giữ trong tài khoản.`} />
              {deposit !== null ? <CheckLine text={`Thẻ mới thu cọc ${formatVnd(deposit)}.`} /> : null}
            </GlassPanel>
          </>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}
