import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterTopupSuggestionsResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import { formatCounterError, formatVnd, isMoneyActionEnabled, parseVndInput } from "../lib/counterLogic";
import { describeResult, type ResultSummary } from "../lib/moneyOps";

/** V3: nạp tiền mặt. Số dư, trừ nợ, số dư sau nạp đều do server tính. */
export default function TopupScreen() {
  const router = useRouter();
  const { api, online, shift, activeCustomer, activeCardUid, activeOtp, runMoney } = useCounterApi();

  const [suggestions, setSuggestions] = useState<CounterTopupSuggestionsResponse | null>(null);
  const [preview, setPreview] = useState<CounterTopupSuggestionsResponse | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [customRaw, setCustomRaw] = useState("");
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ResultSummary | null>(null);

  const userId = activeCustomer?.user_id;
  const proof = { card_uid: activeCardUid ?? undefined, otp_challenge_id: activeOtp?.id };
  const amount = custom ? parseVndInput(customRaw) : (selected ?? 0);
  const minTopup = suggestions?.min_topup ?? 0;

  useEffect(() => {
    if (!userId) return;
    let live = true;
    api
      .getCounterTopupSuggestions({ user_id: userId, card_uid: activeCardUid ?? undefined, otp_challenge_id: activeOtp?.id })
      .then((res) => {
        if (!live) return;
        setSuggestions(res);
        setSelected((cur) => cur ?? res.suggested_amounts[0] ?? res.min_topup);
      })
      .catch((err) => live && setError(formatCounterError(err)));
    return () => {
      live = false;
    };
  }, [activeCardUid, activeOtp?.id, api, userId]);

  const wantPreview = Boolean(suggestions && !suggestions.limited_view && amount >= minTopup);
  useEffect(() => {
    setPreview(null);
    if (!userId || !wantPreview || done) return;
    let live = true;
    const timer = setTimeout(() => {
      api
        .getCounterTopupSuggestions({ user_id: userId, card_uid: activeCardUid ?? undefined, otp_challenge_id: activeOtp?.id, amount })
        .then((res) => live && setPreview(res))
        .catch(() => undefined);
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [activeCardUid, activeOtp?.id, amount, api, done, userId, wantPreview]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer) return <Redirect href="/home" />;

  const canSubmit = isMoneyActionEnabled(online, true, busy) && suggestions !== null && amount >= minTopup && amount > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    const outcome = await runMoney(`Nạp ${formatVnd(amount)} cho ${activeCustomer.short_name}`, {
      kind: "TOPUP",
      body: { user_id: activeCustomer.user_id, ...proof, amount },
    });
    if (outcome.status === "done") setDone(describeResult("TOPUP", outcome.result));
    else if (outcome.status === "failed") setError(formatCounterError(outcome.error));
    setBusy(false);
  };

  return (
    <CounterShell
      title={`Nạp tiền cho ${activeCustomer.short_name}`}
      subtitle={
        suggestions && !suggestions.limited_view
          ? `Số dư ${formatVnd(suggestions.balance ?? 0)}`
          : suggestions
            ? "Theo số điện thoại: không hiện số dư, nợ"
            : "Đang tải mức nạp…"
      }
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
                label={amount > 0 ? `Đã thu ${formatVnd(amount)}` : "Chọn số tiền"}
                loading={busy}
                disabled={!canSubmit}
                onPress={() => void submit()}
              />
            </View>
          </>
        )
      }
    >
      {error ? <Alert tone="chan" title="Không nạp được" message={error} /> : null}
      {done ? <Alert title={done.title} message={done.lines.join(". ")} /> : null}

      {!suggestions ? (
        error ? null : <ActivityIndicator size="large" color={colors.xanhDongCo} />
      ) : done ? null : (
        <ScrollView contentContainerStyle={styles.columns} keyboardShouldPersistTaps="handled">
          <View style={styles.left}>
            <View style={styles.grid}>
              {suggestions.suggested_amounts.map((value) => {
                const active = !custom && selected === value;
                return (
                  <Pressable
                    key={value}
                    disabled={busy}
                    style={[styles.amount, active && styles.amountActive]}
                    onPress={() => {
                      setCustom(false);
                      setSelected(value);
                      setError(null);
                    }}
                  >
                    <Txt weight="number" size={19} color={active ? colors.trangNga : colors.xanhXeBuyt}>
                      {formatVnd(value)}
                    </Txt>
                  </Pressable>
                );
              })}
              <Pressable disabled={busy} style={[styles.amount, custom && styles.amountActive]} onPress={() => setCustom(true)}>
                <Txt weight="semibold" size={16} color={custom ? colors.trangNga : colors.xanhXeBuyt}>
                  Số khác
                </Txt>
              </Pressable>
            </View>
            {custom ? (
              <TextInput
                label={`Số tiền mặt, tối thiểu ${formatVnd(minTopup)}`}
                value={customRaw ? formatVnd(Number(customRaw)).slice(0, -1) : ""}
                onChangeText={(v) => setCustomRaw(v.replace(/\D/g, "").slice(0, 8))}
                keyboardType="number-pad"
              />
            ) : null}
          </View>

          <GlassPanel style={styles.summary}>
            <Txt size={14} color={colors.trangNga}>
              Thu của khách
            </Txt>
            <Txt weight="number" size={40} color={colors.vangDong}>
              {formatVnd(amount)}
            </Txt>
            {preview?.preview_debt_repaid !== undefined ? (
              <View style={styles.line}>
                <Txt size={14} color={colors.trangNga}>
                  Trừ nợ
                </Txt>
                <Txt weight="number" size={18} color={colors.trangNga}>
                  {formatVnd(preview.preview_debt_repaid)}
                </Txt>
              </View>
            ) : null}
            {preview?.preview_balance_after !== undefined ? (
              <View>
                <Txt size={14} color={colors.trangNga}>
                  Số dư sau nạp
                </Txt>
                <Txt weight="number" size={28} color={colors.trangNga}>
                  {formatVnd(preview.preview_balance_after)}
                </Txt>
              </View>
            ) : null}
            <Txt size={13} color={colors.trangNga}>
              Dùng được ngay, không cần chạm lại thẻ.
            </Txt>
          </GlassPanel>
        </ScrollView>
      )}
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flexDirection: "row", gap: 24, alignItems: "flex-start" },
  left: { flex: 1.15, gap: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  amount: {
    width: "47.5%",
    height: 76,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.xanhXeBuyt,
    alignItems: "center",
    justifyContent: "center",
  },
  amountActive: { backgroundColor: colors.xanhXeBuyt },
  summary: { flex: 1, minHeight: 340, justifyContent: "center", gap: 14, padding: 26 },
  line: { flexDirection: "row", justifyContent: "space-between" },
});
