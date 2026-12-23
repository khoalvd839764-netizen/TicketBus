import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { ApiError } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NumPad } from "../features/common/NumPad";
import { useCounterApi } from "../lib/counterApi";
import {
  appendKeypad,
  formatCounterError,
  isValidPhone,
  LOOKUP_REASON_LABELS,
  maskPhone,
} from "../lib/counterLogic";
import { readNfcUid } from "../lib/nfc";

type Stage = "search" | "otp" | "self";

/** V1 (Chờ khách), V5 (Nhập OTP), V6 (Tài khoản của chính mình). */
export default function LookupScreen() {
  const router = useRouter();
  const {
    api,
    online,
    shift,
    selectedReason,
    setActiveCustomer,
    setActiveCardUid,
    setActiveOtpChallengeId,
  } = useCounterApi();

  const [stage, setStage] = useState<Stage>("search");
  const [input, setInput] = useState("");
  const [cardUidInput, setCardUidInput] = useState("");
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [otpPhone, setOtpPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!selectedReason) return <Redirect href="/home" />;

  const goAfterLookup = (reason: typeof selectedReason) => {
    if (reason === "CONCESSION") router.push("/concession");
    else router.push("/customer");
  };

  const doLookup = async (params: { card_uid?: string; phone?: string; otp_challenge_id?: string }) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const res = await api.lookupCounterCustomer({
        reason: selectedReason,
        card_uid: params.card_uid,
        phone: params.phone,
        otp_challenge_id: params.otp_challenge_id,
      });
      setActiveCustomer(res);
      if (params.card_uid) setActiveCardUid(params.card_uid);
      if (params.otp_challenge_id) setActiveOtpChallengeId(params.otp_challenge_id);
      goAfterLookup(selectedReason);
    } catch (err) {
      if (err instanceof ApiError && err.problem.code === "SELF_ACTION_FORBIDDEN") {
        setStage("self");
      } else {
        setError(formatCounterError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleNfcRead = async () => {
    if (busy || !online) return;
    setError(null);
    setInfo("Đang chờ thẻ NFC áp vào mặt sau máy…");
    const tag = await readNfcUid();
    if (!tag) {
      setInfo(null);
      setError("Thiết bị này không hỗ trợ NFC hoặc chưa đọc được thẻ. Nhập mã thẻ hoặc SĐT.");
      return;
    }
    setInfo(null);
    await doLookup({ card_uid: tag.uid });
  };

  const handleSearch = async () => {
    if (busy || !online) return;
    const trimmed = input.trim();
    if (!trimmed) {
      setError("Vui lòng nhập số điện thoại hoặc chạm thẻ NFC.");
      return;
    }
    if (!isValidPhone(trimmed)) {
      await doLookup({ card_uid: trimmed });
      return;
    }
    // TOPUP bằng SĐT không OTP -> chỉ trả tên rút gọn
    if (selectedReason === "TOPUP") {
      await doLookup({ phone: trimmed });
      return;
    }
    // Các lý do khác bằng SĐT -> gửi OTP trước (V5)
    setBusy(true);
    setError(null);
    try {
      const purpose = selectedReason === "REPORT_LOST" ? "REPORT_LOST" : "LOOKUP";
      const ch = await api.requestCounterOtp({ phone: trimmed, purpose });
      setOtpPhone(trimmed);
      setOtpChallengeId(ch.challenge_id);
      setOtpCode("");
      setStage("otp");
      if (__DEV__ && ch.dev_otp) {
        setInfo(`Mã OTP môi trường thử: ${ch.dev_otp}`);
      }
    } catch (err) {
      if (err instanceof ApiError && err.problem.code === "SELF_ACTION_FORBIDDEN") {
        setStage("self");
      } else {
        setError(formatCounterError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (busy || !otpChallengeId || otpCode.length !== 6) {
      setError("Vui lòng nhập đủ 6 chữ số OTP.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.verifyCounterOtp({ challenge_id: otpChallengeId, otp_code: otpCode });
      await doLookup({ phone: otpPhone, otp_challenge_id: otpChallengeId });
    } catch (err) {
      setError(formatCounterError(err));
      setBusy(false);
    }
  };

  if (stage === "self") {
    return (
      <CounterShell
        title="Đây là tài khoản của bạn"
        footer={<Button variant="outline" label="Chọn khách khác" onPress={() => router.replace("/home")} />}
      >
        <Alert
          tone="chan"
          title="Không thao tác được trên ví, thẻ của chính mình"
          message="Quy tắc này áp dụng cho mọi nhân viên, để không ai tự kiểm soát việc của mình."
        />
        <View style={styles.tipBox}>
          <Icon name="phone" size={20} color={colors.xanhDongCo} />
          <Txt size={15} color={colors.muc}>
            Nhờ thu ngân khác phục vụ.
          </Txt>
        </View>
        <View style={styles.tipBox}>
          <Icon name="ticket" size={20} color={colors.xanhDongCo} />
          <Txt size={15} color={colors.muc}>
            Tự nạp tiền, xem lịch sử trên App Hành khách.
          </Txt>
        </View>
      </CounterShell>
    );
  }

  if (stage === "otp") {
    return (
      <CounterShell
        title="Xác nhận đúng khách"
        subtitle={`Mã OTP gửi tới số ${maskPhone(otpPhone)}`}
        footer={
          <>
            <View style={{ flex: 1 }}>
              <Button
                variant="outline"
                label="Gửi lại mã"
                disabled={busy || !online}
                onPress={() => {
                  setStage("search");
                  setOtpCode("");
                }}
              />
            </View>
            <View style={{ flex: 1.5 }}>
              <Button
                label="Xác nhận, mở khách"
                loading={busy}
                disabled={!online || busy || otpCode.length !== 6}
                onPress={() => void handleVerifyOtp()}
              />
            </View>
          </>
        }
      >
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone="chan" title="Không xác nhận được OTP" message={error} /> : null}
        <TextInput
          label="Mã OTP (6 chữ số)"
          value={otpCode}
          onChangeText={(v) => {
            setOtpCode(v.replace(/\D/g, "").slice(0, 6));
            setError(null);
          }}
          keyboardType="number-pad"
          maxLength={6}
        />
        <GlassPanel style={styles.otpInfoPanel}>
          <View style={styles.otpInfoHead}>
            <Icon name="lock" size={20} color={colors.vangDong} />
            <Txt weight="bold" size={16} color={colors.vangDong}>
              Vì sao cần mã
            </Txt>
          </View>
          <Txt size={14} color={colors.trangNga}>
            • Khách không có thẻ hay QR nên phải chứng minh số điện thoại là của mình.
          </Txt>
          <Txt size={14} color={colors.trangNga}>
            • Mã gửi tới {maskPhone(otpPhone)}, chỉ dùng một lần và có thời hạn.
          </Txt>
          <Txt size={14} color={colors.trangNga}>
            • Sai mã nhiều lần thì phải gửi mã mới.
          </Txt>
        </GlassPanel>
      </CounterShell>
    );
  }

  return (
    <CounterShell
      title={`Tìm khách: ${LOOKUP_REASON_LABELS[selectedReason]}`}
      subtitle="Chạm thẻ NFC hoặc nhập số điện thoại của khách"
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Đổi lý do" onPress={() => router.replace("/home")} />
          </View>
          <View style={{ flex: 1.4 }}>
            <Button
              label="Tìm"
              loading={busy}
              disabled={!online || busy}
              onPress={() => void handleSearch()}
            />
          </View>
        </>
      }
    >
      {info ? <Alert title={info} /> : null}
      {error ? <Alert tone="chan" title="Không tìm thấy khách" message={error} /> : null}

      <ScrollView contentContainerStyle={styles.columns}>
        <View style={styles.leftCol}>
          <GlassPanel style={styles.nfcPanel}>
            <Icon name="nfc" size={44} color={colors.vangDong} />
            <Txt weight="bold" size={24} color={colors.trangNga} align="center">
              Chạm thẻ NFC của khách
            </Txt>
            <Txt size={14} color={colors.trangNga} align="center" style={{ opacity: 0.85 }}>
              Áp thẻ vào mặt sau máy tính bảng
            </Txt>
            <Button
              variant="accent"
              label="Đọc thẻ NFC"
              disabled={!online || busy}
              onPress={() => void handleNfcRead()}
            />
          </GlassPanel>

          {__DEV__ ? (
            <View style={styles.devBox}>
              <TextInput
                label="Mã thẻ NFC (chỉ bản dev, gọi API thật)"
                value={cardUidInput}
                onChangeText={setCardUidInput}
                autoCapitalize="characters"
              />
              <Button
                variant="outline"
                label="Tra cứu mã thẻ"
                disabled={!online || busy || !cardUidInput.trim()}
                onPress={() => void doLookup({ card_uid: cardUidInput.trim() })}
              />
            </View>
          ) : null}
        </View>

        <View style={styles.rightCol}>
          <TextInput
            label="Số điện thoại khách"
            value={input}
            onChangeText={(v) => {
              setInput(v);
              setError(null);
            }}
            keyboardType="phone-pad"
          />
          <NumPad
            showTripleZero={false}
            disabled={busy}
            onKey={(k) => {
              setInput((cur) => appendKeypad(cur, k, 12));
              setError(null);
            }}
          />
        </View>
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: "row", gap: 24, alignItems: "flex-start" },
  leftCol: { flex: 1.1, gap: 12 },
  rightCol: { flex: 1, gap: 12 },
  nfcPanel: { minHeight: 240, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  devBox: { gap: 8, paddingTop: 4 },
  tipBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: colors.khoiNen,
  },
  otpInfoPanel: { gap: 10, padding: 22 },
  otpInfoHead: { flexDirection: "row", alignItems: "center", gap: 8 },
});
