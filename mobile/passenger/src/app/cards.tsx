import React, { useCallback, useEffect, useState } from "react";
import { Alert, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import type { PassengerCard } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, GlassPanel, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { Header, MessageView, SheetScreen } from "../features/common/ui";
import { formatMoney } from "../features/home/money";
import { usePassengerApi } from "../lib/api";

/** N2 · Thẻ NFC của mình và thẻ quản lý hộ, báo mất có OTP. */
export default function CardsRoute() {
  const router = useRouter();
  const { api, session } = usePassengerApi();
  const [owned, setOwned] = useState<PassengerCard[]>([]);
  const [managed, setManaged] = useState<PassengerCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [otpCardId, setOtpCardId] = useState<string | null>(null);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPassengerCards();
      setOwned(res.owned);
      setManaged(res.managed);
    } catch {
      setError("Không tải được danh sách thẻ NFC.");
    } finally {
      setLoading(false);
    }
  }, [api, session]);

  useEffect(() => {
    void load();
  }, [load]);

  const startReportLost = async (card: PassengerCard) => {
    setBusy(true);
    try {
      const res = await api.requestReportLostCardOtp(card.id);
      const cid = (res as { otp_challenge_id?: string; challenge_id?: string }).otp_challenge_id ?? res.challenge_id;
      setChallengeId(cid);
      setOtpCardId(card.id);
      setOtpCode("");
      Alert.alert("Đã gửi OTP", "Vui lòng nhập mã xác nhận để khóa thẻ vĩnh viễn do báo mất.");
    } catch {
      Alert.alert("Lỗi", "Không gửi được mã OTP báo mất thẻ.");
    } finally {
      setBusy(false);
    }
  };

  const confirmReportLost = async () => {
    if (!otpCardId || !challengeId || !otpCode.trim()) return;
    setBusy(true);
    try {
      await api.reportLostCard(otpCardId, {
        otp_challenge_id: challengeId,
        code: otpCode.trim(),
        reason: "Khách báo mất trên ứng dụng",
      });
      setOtpCardId(null);
      setChallengeId(null);
      setOtpCode("");
      Alert.alert("Đã khóa thẻ", "Thẻ đã được đưa vào danh sách chặn.");
      await load();
    } catch {
      Alert.alert("Lỗi", "Mã OTP không đúng hoặc đã hết hạn.");
    } finally {
      setBusy(false);
    }
  };

  const renderCard = (card: PassengerCard, mine: boolean) => (
    <GlassPanel key={card.id} drum radius={40} style={styles.card}>
      <View style={styles.row}>
        <Txt weight="bold" size={17} color={colors.trangNga} style={styles.flex}>
          {mine ? "Thẻ của tôi" : "Thẻ quản lý hộ"}
        </Txt>
        <StatusBadge
          tone={card.status === "ACTIVE" ? "tot" : "xau"}
          label={card.status === "ACTIVE" ? "Đang dùng" : card.status === "LOCKED" ? "Đã khóa" : "Đã trả"}
        />
      </View>
      <Txt size={14} color={colors.trangNga}>
        {mine ? "Dùng chung ví với app" : card.owner_name ? `Người thân: ${card.owner_name}` : "Bạn đang quản lý hộ"}
      </Txt>
      <Txt weight="number" size={26} color={colors.vangDong}>
        Số cuối {card.uid.slice(-4)}
      </Txt>
      {!mine && typeof card.balance === "number" ? (
        <Txt weight="bold" size={14} color={colors.trangNga}>
          Số dư ví: {formatMoney(card.balance)}
          {card.debt_balance && card.debt_balance > 0 ? ` · Đang nợ ${formatMoney(card.debt_balance)}` : ""}
        </Txt>
      ) : null}
      {card.expiry_date ? (
        <Txt size={13} color={colors.trangNga}>Hạn thẻ: {card.expiry_date.split("-").reverse().join("/")}</Txt>
      ) : null}
      <View style={styles.actions}>
        {mine ? (
          <Button compact variant="soft" label="Lịch sử" onPress={() => router.dismissTo("/trips")} style={styles.flex} />
        ) : card.status !== "RETURNED" ? (
          <Button
            compact
            variant="soft"
            label="Nạp tiền"
            onPress={() => router.push({ pathname: "/topup", params: { cardId: card.id } })}
            style={styles.flex}
          />
        ) : null}
        {card.status === "ACTIVE" ? (
          <Button compact variant="danger" label="Báo mất" disabled={busy} onPress={() => void startReportLost(card)} style={styles.flex} />
        ) : null}
      </View>
    </GlassPanel>
  );

  const deposit = owned[0]?.deposit_amount ?? managed[0]?.deposit_amount;

  return (
    <SheetScreen header={<Header title="Thẻ NFC" onBack={() => router.back()} />}>
      <View style={styles.list}>
        {loading ? <Txt color={colors.chuPhu}>Đang tải danh sách thẻ…</Txt> : null}
        {error ? <Txt color={colors.tuChoi}>{error}</Txt> : null}
        {otpCardId ? (
          <View style={styles.otp}>
            <TextInput label="Mã OTP báo mất thẻ" value={otpCode} onChangeText={setOtpCode} keyboardType="number-pad" maxLength={6} />
            <Button label="Xác nhận khóa thẻ" loading={busy} onPress={() => void confirmReportLost()} />
            <Button label="Hủy" variant="soft" onPress={() => setOtpCardId(null)} />
          </View>
        ) : null}
        {owned.map((c) => renderCard(c, true))}
        {managed.map((c) => renderCard(c, false))}
        {!loading && !error && !owned.length && !managed.length ? (
          <MessageView
            icon="nfc"
            title="Chưa có thẻ NFC"
            message="Thẻ của bạn và thẻ quản lý hộ sẽ hiện ở đây sau khi phát hành tại quầy."
          />
        ) : null}
        <Txt size={14} color={colors.chuPhu}>
          Cần thẻ mới? Ra quầy, mang theo tiền cọc{deposit ? ` ${formatMoney(deposit)}` : ""}.
        </Txt>
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: 12 },
  card: { padding: 20, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  actions: { flexDirection: "row", gap: 10, marginTop: 6 },
  otp: { gap: 10, padding: 14, borderRadius: radii.input, borderWidth: 1.5, borderColor: colors.vangDong },
});
