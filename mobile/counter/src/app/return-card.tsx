import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { ApiError, type CounterCardReturnPreviewResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatVnd, isMoneyActionEnabled } from "../lib/counterLogic";

/** W4 & W5: Trả thẻ — LUÔN gọi preview từ server trước, hiện số chi & giữ lại trong ví, bắt khách đồng ý. */
export default function ReturnCardScreen() {
  const router = useRouter();
  const { api, online, shift, setShift, activeCustomer, activeCardUid, returnCardIdem } = useCounterApi();

  const cards = activeCustomer?.cards ?? [];
  const targetCard =
    cards.find((c) => activeCardUid && c.uid === activeCardUid) ??
    cards.find((c) => c.status === "ACTIVE");

  const [cardDamaged, setCardDamaged] = useState(false);
  const [preview, setPreview] = useState<CounterCardReturnPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const loadPreview = useCallback(
    async (damaged: boolean) => {
      if (!targetCard) return;
      setLoading(true);
      setError(null);
      setConsent(false);
      try {
        const res = await api.previewReturnCounterCard(targetCard.id, damaged);
        setPreview(res);
      } catch (err) {
        setPreview(null);
        setError(formatCounterError(err));
      } finally {
        setLoading(false);
      }
    },
    [api, targetCard],
  );

  useEffect(() => {
    void loadPreview(cardDamaged);
  }, [cardDamaged, loadPreview]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer || !targetCard) return <Redirect href="/customer" />;

  const handleConfirm = async () => {
    if (!preview || !consent || preview.insufficient_shift_cash || busy || !online) return;
    setBusy(true);
    setError(null);
    const sig = `return:${targetCard.id}:${cardDamaged}:${preview.total_paid_out}:${preview.kept_in_wallet}`;
    const idemKey = returnCardIdem.getOrCreate(sig);
    try {
      const res = await api.returnCounterCard(
        targetCard.id,
        {
          customer_consent: true,
          card_damaged: cardDamaged,
          expected_total_paid_out: preview.total_paid_out,
          expected_kept_in_wallet: preview.kept_in_wallet,
        },
        idemKey,
      );
      returnCardIdem.clear();
      if (typeof res.shift_cash === "number") {
        setShift({ ...shift, cash_collected: res.shift_cash });
      }
      setDoneMsg(
        `Đã trả thẻ ${targetCard.uid.slice(-4)}. Chi tiền mặt: ${formatVnd(res.total_paid_out)}${
          (res.kept_in_wallet ?? 0) > 0 ? `, giữ lại trong ví: ${formatVnd(res.kept_in_wallet ?? 0)}` : ""
        }.`,
      );
    } catch (err) {
      returnCardIdem.clear();
      if (err instanceof ApiError && err.problem.code === "RETURN_PREVIEW_CHANGED") {
        const ext = err.problem as unknown as Partial<CounterCardReturnPreviewResponse>;
        if (typeof ext.total_paid_out === "number" && typeof ext.kept_in_wallet === "number") {
          setPreview((cur) => (cur ? { ...cur, ...ext } : cur));
        } else {
          await loadPreview(cardDamaged);
        }
        setConsent(false);
        setError("Số tiền hoàn đã thay đổi. Vui lòng xem lại số mới và xác nhận lại cùng khách hàng.");
      } else {
        setError(formatCounterError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title={`Trả thẻ ${targetCard.uid.slice(-4)}`}
      subtitle={activeCustomer.short_name}
      footer={
        doneMsg ? (
          <Button label="Về phục vụ khách mới" onPress={() => router.replace("/home")} />
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Hủy" disabled={busy} onPress={() => router.back()} />
            </View>
            <View style={{ flex: 1.8 }}>
              <Button
                label={
                  preview
                    ? `Khách đồng ý, đã trả ${formatVnd(preview.total_paid_out)}`
                    : "Đang tải số hoàn…"
                }
                loading={busy}
                disabled={
                  !isMoneyActionEnabled(online, Boolean(shift), busy) ||
                  !preview ||
                  preview.insufficient_shift_cash ||
                  !consent
                }
                onPress={() => void handleConfirm()}
              />
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }}>
        {error ? <Alert tone="chan" title="Lưu ý" message={error} /> : null}
        {doneMsg ? <Alert tone="nhac" title="Trả thẻ thành công" message={doneMsg} /> : null}

        <View style={styles.toggleRow}>
          <Pressable
            disabled={busy || Boolean(doneMsg)}
            style={[styles.modeBtn, !cardDamaged && styles.modeBtnActive]}
            onPress={() => setCardDamaged(false)}
          >
            <Txt weight="semibold" size={14} color={!cardDamaged ? colors.trangNga : colors.muc}>
              Thẻ còn nguyên
            </Txt>
          </Pressable>
          <Pressable
            disabled={busy || Boolean(doneMsg)}
            style={[styles.modeBtn, cardDamaged && styles.modeBtnActive]}
            onPress={() => setCardDamaged(true)}
          >
            <Txt weight="semibold" size={14} color={cardDamaged ? colors.trangNga : colors.muc}>
              Thẻ hỏng (không hoàn cọc)
            </Txt>
          </Pressable>
        </View>

        {loading ? (
          <ActivityIndicator size="large" color={colors.xanhDongCo} />
        ) : preview ? (
          <>
            <GlassPanel style={styles.hero}>
              <Txt size={14} color={colors.trangNga} style={{ opacity: 0.85 }}>
                Trả khách tiền mặt, hạn mức {formatVnd(preview.refund_limit)}
              </Txt>
              <Txt weight="number" size={44} color={colors.vangDong}>
                {formatVnd(preview.total_paid_out)}
              </Txt>
            </GlassPanel>

            {preview.insufficient_shift_cash ? (
              <Alert
                tone="chan"
                title="Quỹ ca không đủ tiền cọc"
                message={`Quỹ ca hiện có ${formatVnd(preview.shift_cash)}, chưa đủ hoàn cọc ${formatVnd(preview.deposit_eligible)}. Chưa nhận lại thẻ.`}
              />
            ) : null}

            <View style={styles.table}>
              <Row label={cardDamaged ? "Hoàn cọc (thẻ hỏng)" : "Hoàn cọc, thẻ còn nguyên"} value={formatVnd(preview.deposit_refunded)} />
              <Row label="Số dư ví hiện tại" value={formatVnd(preview.balance)} />
              <Row label="Trừ nợ" value={formatVnd(preview.debt_balance)} />
              <Row label="Giữ lại trong ví của khách" value={formatVnd(preview.kept_in_wallet)} bold />
            </View>

            <Pressable
              disabled={preview.insufficient_shift_cash || busy || Boolean(doneMsg)}
              style={[styles.consentBox, consent && styles.consentBoxActive]}
              onPress={() => setConsent((v) => !v)}
            >
              <Txt weight="semibold" size={14} color={colors.muc}>
                {consent ? "✓ " : "☐ "}
                Khách đồng ý nhận {formatVnd(preview.total_paid_out)}
                {preview.kept_in_wallet > 0 ? ` và giữ ${formatVnd(preview.kept_in_wallet)} trong ví` : ""}. Thẻ này bị khóa vĩnh viễn.
              </Txt>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}

function Row({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.row}>
      <Txt weight={bold ? "bold" : "regular"} size={15} color={bold ? colors.muc : colors.chuPhu}>
        {label}
      </Txt>
      <Txt weight="number" size={16} color={colors.muc}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  toggleRow: { flexDirection: "row", gap: 10 },
  modeBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.duongKe,
    alignItems: "center",
    backgroundColor: colors.trangNga,
  },
  modeBtnActive: {
    backgroundColor: colors.xanhDongCo,
    borderColor: colors.xanhDongCo,
  },
  hero: { padding: 26, gap: 6 },
  table: { gap: 10, paddingVertical: 4 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  consentBox: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.khoiNen,
    borderWidth: 1,
    borderColor: colors.duongKe,
  },
  consentBoxActive: {
    borderColor: colors.xanhDongCo,
  },
});
