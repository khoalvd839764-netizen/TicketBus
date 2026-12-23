import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterCardReturnPreviewResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { Chip, Row } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { errorCode, formatCounterError, formatVnd, isMoneyActionEnabled } from "../lib/counterLogic";
import { describeResult, type ResultSummary } from "../lib/moneyOps";

/** W4 và W5: trả thẻ. Luôn hỏi server số chi và số giữ lại trước khi khách đồng ý. */
export default function ReturnCardScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer, activeCardUid, runMoney } = useCounterApi();

  const cards = activeCustomer?.cards ?? [];
  const target =
    cards.find((c) => activeCardUid && c.uid === activeCardUid && c.status === "ACTIVE") ??
    cards.find((c) => c.status === "ACTIVE");
  const targetId = target?.id;

  const [damaged, setDamaged] = useState(false);
  const [preview, setPreview] = useState<CounterCardReturnPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ResultSummary | null>(null);

  const loadPreview = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    setPreview(null);
    try {
      setPreview(await api.previewReturnCounterCard(targetId, damaged));
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setLoading(false);
    }
  }, [api, damaged, targetId]);

  useEffect(() => {
    setError(null);
    void loadPreview();
  }, [loadPreview]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer || activeCustomer.limited_view || !target) return <Redirect href="/customer" />;

  const canReturn = isMoneyActionEnabled(online, true, busy) && preview !== null && !preview.insufficient_shift_cash;

  const submit = async () => {
    if (!canReturn || !preview) return;
    setBusy(true);
    setError(null);
    const outcome = await runMoney(`Trả thẻ ${target.uid.slice(-4)} của ${activeCustomer.short_name}`, {
      kind: "RETURN",
      cardId: target.id,
      body: {
        customer_consent: true,
        card_damaged: damaged,
        expected_total_paid_out: preview.total_paid_out,
        expected_kept_in_wallet: preview.kept_in_wallet,
      },
    });
    if (outcome.status === "done") setDone(describeResult("RETURN", outcome.result));
    else if (outcome.status === "failed") {
      if (errorCode(outcome.error) === "RETURN_PREVIEW_CHANGED") {
        await loadPreview();
        setError("Số tiền hoàn đã thay đổi. Xem lại số mới và xác nhận lại với khách.");
      } else {
        setError(formatCounterError(outcome.error));
      }
    }
    setBusy(false);
  };

  const kept = preview?.kept_in_wallet ?? 0;

  return (
    <CounterShell
      title={`Trả thẻ ${target.uid.slice(-4)}`}
      subtitle={activeCustomer.short_name}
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
              <Button
                label={
                  !preview
                    ? "Đang lấy số hoàn…"
                    : `${kept > 0 ? "Khách đồng ý, đã trả" : "Đã trả"} ${formatVnd(preview.total_paid_out)}`
                }
                loading={busy}
                disabled={!canReturn}
                onPress={() => void submit()}
              />
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
        {error ? <Alert tone="chan" title="Lưu ý" message={error} /> : null}
        {done ? <Alert title={done.title} message={done.lines.join(". ")} /> : null}
        {!done ? (
          <View style={styles.chips}>
            <Chip label="Thẻ còn nguyên" active={!damaged} disabled={busy} onPress={() => setDamaged(false)} />
            <Chip label="Thẻ hỏng do khách (không hoàn cọc)" active={damaged} disabled={busy} onPress={() => setDamaged(true)} />
          </View>
        ) : null}
        {done ? null : loading ? (
          <ActivityIndicator size="large" color={colors.xanhDongCo} />
        ) : preview ? (
          <>
            <GlassPanel drum style={styles.hero}>
              <Txt size={14} color={colors.trangNga}>
                Trả khách tiền mặt{kept > 0 ? `, hạn mức ${formatVnd(preview.refund_limit)}` : ""}
              </Txt>
              <Txt weight="number" size={48} color={colors.vangDong}>
                {formatVnd(preview.total_paid_out)}
              </Txt>
            </GlassPanel>
            {preview.insufficient_shift_cash ? (
              <Alert
                tone="chan"
                title="Quỹ ca không đủ tiền cọc"
                message={`Quỹ ca hiện có ${formatVnd(preview.shift_cash)}. Chưa nhận lại thẻ, hẹn khách quay lại.`}
              />
            ) : null}
            <Row label={damaged ? "Hoàn cọc (thẻ hỏng)" : "Hoàn cọc, thẻ còn nguyên"} value={formatVnd(preview.deposit_refunded)} />
            <Row label="Số dư" value={formatVnd(preview.balance)} />
            <Row label="Trừ nợ" value={formatVnd(preview.debt_balance)} />
            {kept > 0 ? <Row label="Giữ lại trong ví của khách" value={formatVnd(kept)} bold /> : null}
            <Alert
              title={
                kept > 0
                  ? `Khách đồng ý giữ ${formatVnd(kept)} trong ví. Thẻ này bị khóa vĩnh viễn.`
                  : "Thẻ sẽ bị khóa vĩnh viễn sau khi trả."
              }
            />
          </>
        ) : (
          <Button variant="outline" label="Tải lại số hoàn" onPress={() => void loadPreview()} />
        )}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", gap: 10 },
  hero: { padding: 24, gap: 4, minHeight: 130 },
});
