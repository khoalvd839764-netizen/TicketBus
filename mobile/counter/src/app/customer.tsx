import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterTopupSuggestionsResponse } from "@ticketbus/api-client";
import { alerts, colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Icon, RouteBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { Chip } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import {
  COMPLAINT_REASON_LABELS,
  concessionLabel,
  formatCounterError,
  formatDateTimeVn,
  formatVnd,
} from "../lib/counterLogic";

type ComplaintReason = keyof typeof COMPLAINT_REASON_LABELS;

/** V2 (thông tin khách) và V7 (khi khiếu nại). */
export default function CustomerScreen() {
  const router = useRouter();
  const { api, online, shift, selectedReason, activeCustomer, activeCardUid, activeOtp } = useCounterApi();
  const [suggestions, setSuggestions] = useState<CounterTopupSuggestionsResponse | null>(null);
  const [pickedTrip, setPickedTrip] = useState<string | null>(null);
  const [reason, setReason] = useState<ComplaintReason>("WRONG_FARE");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const limited = Boolean(activeCustomer?.limited_view);
  const userId = activeCustomer?.user_id;

  useEffect(() => {
    if (!userId || limited) return;
    let live = true;
    api
      .getCounterTopupSuggestions({ user_id: userId, card_uid: activeCardUid ?? undefined, otp_challenge_id: activeOtp?.id })
      .then((res) => live && setSuggestions(res))
      .catch(() => live && setSuggestions(null)); // chỉ là dòng nhắc, lỗi thì bỏ
    return () => {
      live = false;
    };
  }, [activeCardUid, activeOtp?.id, api, limited, userId]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer) return <Redirect href="/home" />;

  const complaint = selectedReason === "COMPLAINT" && !limited;
  const cards = activeCustomer.cards ?? [];
  const usable =
    cards.find((c) => activeCardUid && c.uid === activeCardUid && c.status === "ACTIVE") ??
    cards.find((c) => c.status === "ACTIVE");
  const lockedCard = usable ? undefined : cards.find((c) => c.status === "LOCKED");
  const shownCard = usable ?? lockedCard;
  const passes = activeCustomer.passes?.length ?? 0;

  const submitComplaint = async () => {
    if (busy || !online || !pickedTrip) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.createCounterComplaint({
        user_id: activeCustomer.user_id,
        reason,
        scan_log_ids: [pickedTrip],
        description: description.trim() || undefined,
      });
      setSuccess(`Đã gửi khiếu nại hộ (mã ${res.id.slice(0, 8)}). Trung tâm sẽ xử lý.`);
      setPickedTrip(null);
      setDescription("");
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  const subtitle = limited
    ? "Nạp tiền bằng số điện thoại: chỉ hiện tên rút gọn. Lần tra cứu này được ghi nhật ký"
    : `${activeCustomer.phone ?? ""}${
        complaint ? ". Lý do: Khiếu nại" : shownCard ? `, thẻ số cuối ${shownCard.uid.slice(-4)}${lockedCard ? " (đã khóa)" : ""}` : ", chưa có thẻ"
      }. Lần tra cứu này được ghi nhật ký`;

  return (
    <CounterShell
      title={activeCustomer.short_name}
      subtitle={subtitle}
      footer={
        limited ? (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Đổi khách" onPress={() => router.replace("/home")} />
            </View>
            <View style={{ flex: 1.6 }}>
              <Button label="Nạp tiền" disabled={!online} onPress={() => router.push("/topup")} />
            </View>
          </>
        ) : complaint ? (
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Đổi lý do" onPress={() => router.replace("/home")} />
          </View>
        ) : (
          <>
            <View style={{ flex: 2 }}>
              <Button label="Nạp tiền" disabled={!online} onPress={() => router.push("/topup")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                variant="danger"
                label={lockedCard ? "Làm lại thẻ" : "Báo mất"}
                disabled={!online || !shownCard}
                onPress={() => router.push("/report-lost")}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Đổi thẻ lỗi" disabled={!online || !usable} onPress={() => router.push("/replace-card")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Trả thẻ" disabled={!online || !usable} onPress={() => router.push("/return-card")} />
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }} keyboardShouldPersistTaps="handled">
        {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
        {success ? <Alert title="Thành công" message={success} /> : null}

        {!limited ? (
          <GlassPanel style={styles.summary}>
            <Stat label="Số dư" value={formatVnd(activeCustomer.balance ?? 0)} big />
            <Stat label="Nợ" value={(activeCustomer.debt_balance ?? 0) > 0 ? formatVnd(activeCustomer.debt_balance ?? 0) : "Không"} />
            <Stat label="Ưu đãi" value={concessionLabel(activeCustomer.concession_type, activeCustomer.concession_valid_until)} />
            <Stat label="Vé tháng" value={passes > 0 ? `${passes} vé` : "Không có"} />
          </GlassPanel>
        ) : null}

        {!limited && suggestions && !suggestions.limited_view ? (
          <View style={styles.hint}>
            <Icon name="bus" size={18} color={alerts.nhac.fg} />
            <Txt weight="semibold" size={14} color={colors.muc}>
              Cần có {formatVnd(suggestions.min_boarding_balance)} khi lên.{" "}
              {suggestions.low_balance_warning ? "Đang thiếu, nên nạp thêm." : "Đang đủ."}
            </Txt>
          </View>
        ) : null}

        {complaint ? (
          <View style={{ gap: 4 }}>
            <Txt weight="bold" size={16} color={colors.muc}>
              Chuyến gần nhất
            </Txt>
            {(activeCustomer.recent_trips ?? []).length === 0 ? <Alert title="Chưa có chuyến đi nào" /> : null}
            {(activeCustomer.recent_trips ?? []).map((t) => (
              <View key={t.id} style={styles.trip}>
                <View style={styles.tripRow}>
                  <RouteBadge refCode={t.route_ref ?? "--"} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="bold" size={15} color={colors.muc}>
                      Lên trạm {t.board_stop_seq ?? "?"}
                      {t.exit_stop_seq ? `, xuống trạm ${t.exit_stop_seq}` : ", chưa ghi nhận xuống"}
                    </Txt>
                    <Txt size={13} color={colors.chuPhu}>
                      {formatDateTimeVn(t.scanned_at)}
                      {t.fare_paid < t.fare_charged ? `, thu ${formatVnd(t.fare_charged)} lúc lên` : ""}
                    </Txt>
                  </View>
                  <Txt weight="number" size={18} color={colors.muc}>
                    {formatVnd(t.fare_paid)}
                  </Txt>
                  <Button
                    compact
                    variant="outline"
                    label={pickedTrip === t.id ? "Bỏ chọn" : "Khiếu nại hộ"}
                    onPress={() => setPickedTrip(pickedTrip === t.id ? null : t.id)}
                  />
                </View>
                {pickedTrip === t.id ? (
                  <View style={{ gap: 10 }}>
                    <View style={styles.chips}>
                      {(Object.keys(COMPLAINT_REASON_LABELS) as ComplaintReason[]).map((r) => (
                        <Chip key={r} label={COMPLAINT_REASON_LABELS[r]} active={reason === r} onPress={() => setReason(r)} />
                      ))}
                    </View>
                    <TextInput label="Mô tả thêm (tùy chọn)" value={description} onChangeText={setDescription} />
                    <Button label="Gửi Trung tâm" loading={busy} disabled={!online || busy} onPress={() => void submitComplaint()} />
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <View style={{ gap: 2 }}>
      <Txt size={13} color={colors.trangNga}>
        {label}
      </Txt>
      <Txt weight="number" size={big ? 32 : 19} color={big ? colors.vangDong : colors.trangNga}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 24, paddingVertical: 18, gap: 12 },
  hint: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 14, backgroundColor: alerts.nhac.bg },
  trip: { gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.duongKe },
  tripRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
