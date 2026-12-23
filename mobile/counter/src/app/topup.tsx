import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { CounterTopupSuggestionsResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import {
  formatCounterError,
  formatVnd,
  isAmbiguousNetworkError,
  isMoneyActionEnabled,
  parseVndInput,
} from "../lib/counterLogic";

/** V3: Nạp tiền mặt — giữ Idempotency-Key khi gửi lại do mất mạng/hết giờ. */
export default function TopupScreen() {
  const router = useRouter();
  const { api, online, shift, setShift, activeCustomer, activeCardUid, topupIdem } = useCounterApi();

  const [suggestions, setSuggestions] = useState<CounterTopupSuggestionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedAmount, setSelectedAmount] = useState<number | null>(null);
  const [customRaw, setCustomRaw] = useState("");
  const [customMode, setCustomMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!activeCustomer) return;
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getCounterTopupSuggestions({
        user_id: activeCustomer.user_id,
        card_uid: activeCardUid ?? undefined,
      })
      .then((res) => {
        if (!active) return;
        setSuggestions(res);
        setSelectedAmount(res.suggested_amounts[0] ?? res.min_topup);
      })
      .catch((err) => {
        if (active) setError(formatCounterError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeCardUid, activeCustomer, api]);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer) return <Redirect href="/home" />;

  const amount = customMode ? parseVndInput(customRaw) : (selectedAmount ?? 0);
  const canSubmit = isMoneyActionEnabled(online, Boolean(shift), busy) && amount > 0 && !doneMsg;

  const submitTopup = async () => {
    if (!canSubmit && !uncertain) return;
    setBusy(true);
    setError(null);
    const sig = `topup:${activeCustomer.user_id}:${amount}`;
    const idemKey = topupIdem.getOrCreate(sig);
    try {
      const res = await api.counterCashTopup(
        {
          user_id: activeCustomer.user_id,
          card_uid: activeCardUid ?? undefined,
          amount,
        },
        idemKey,
      );
      topupIdem.clear();
      setUncertain(false);
      if (typeof res.shift_cash === "number") {
        setShift({ ...shift, cash_collected: res.shift_cash });
      }
      setDoneMsg(
        `Đã nạp ${formatVnd(res.amount)}${res.debt_repaid ? ` (đã trừ nợ ${formatVnd(res.debt_repaid)})` : ""}. Số dư mới: ${formatVnd(res.balance)}.`,
      );
    } catch (err) {
      if (isAmbiguousNetworkError(err)) {
        // Không xóa Idempotency-Key! Hỏi lại bằng cùng khóa để chống thu tiền lần hai.
        setUncertain(true);
        setError("Chưa rõ kết quả do mất mạng hoặc hết giờ. Nhấn \"Kiểm tra lại kết quả\" (không thu tiền lần hai).");
      } else {
        topupIdem.clear();
        setUncertain(false);
        setError(formatCounterError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title={`Nạp tiền cho ${activeCustomer.short_name}`}
      subtitle={
        suggestions
          ? `Tối thiểu ${formatVnd(suggestions.min_topup)}${suggestions.debt_balance > 0 ? ` · Đang nợ ${formatVnd(suggestions.debt_balance)}` : ""}`
          : "Đang tải gợi ý mức nạp từ server…"
      }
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
                  uncertain
                    ? "Đang kiểm tra — bấm để hỏi lại"
                    : amount > 0
                      ? `Đã thu ${formatVnd(amount)}`
                      : "Chọn số tiền"
                }
                loading={busy}
                disabled={uncertain ? busy || !online : !canSubmit}
                onPress={() => void submitTopup()}
              />
            </View>
          </>
        )
      }
    >
      {error ? <Alert tone={uncertain ? "nhac" : "chan"} title={uncertain ? "Đang kiểm tra giao dịch" : "Không nạp được"} message={error} /> : null}
      {doneMsg ? <Alert tone="nhac" title="Nạp tiền thành công" message={doneMsg} /> : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.xanhDongCo} />
        </View>
      ) : (
        <View style={styles.columns}>
          <View style={styles.leftCol}>
            <View style={styles.grid}>
              {(suggestions?.suggested_amounts ?? []).map((amt) => {
                const active = !customMode && selectedAmount === amt;
                return (
                  <Pressable
                    key={amt}
                    disabled={busy || Boolean(doneMsg) || uncertain}
                    style={[styles.amtBtn, active && styles.amtBtnActive]}
                    onPress={() => {
                      setCustomMode(false);
                      setSelectedAmount(amt);
                      setError(null);
                    }}
                  >
                    <Txt weight="number" size={18} color={active ? colors.trangNga : colors.muc}>
                      {formatVnd(amt)}
                    </Txt>
                  </Pressable>
                );
              })}
              <Pressable
                disabled={busy || Boolean(doneMsg) || uncertain}
                style={[styles.amtBtn, customMode && styles.amtBtnActive]}
                onPress={() => setCustomMode(true)}
              >
                <Txt weight="semibold" size={16} color={customMode ? colors.trangNga : colors.muc}>
                  Số khác
                </Txt>
              </Pressable>
            </View>

            {customMode ? (
              <TextInput
                label="Nhập số tiền mặt (đ)"
                value={customRaw}
                onChangeText={(v) => setCustomRaw(v.replace(/\D/g, ""))}
                keyboardType="number-pad"
              />
            ) : null}
          </View>

          <GlassPanel style={styles.summary}>
            <Txt size={14} color={colors.trangNga} style={{ opacity: 0.85 }}>
              Thu của khách
            </Txt>
            <Txt weight="number" size={40} color={colors.vangDong}>
              {formatVnd(amount)}
            </Txt>
            <Txt size={13} color={colors.trangNga} style={{ opacity: 0.85 }}>
              Dùng được ngay sau khi server xác nhận, không cần chạm lại thẻ.
            </Txt>
            {suggestions?.low_balance_warning ? (
              <Txt size={13} color={colors.vangDong}>
                Khách có số dư thấp hoặc đang nợ — server tự trừ nợ trước.
              </Txt>
            ) : null}
          </GlassPanel>
        </View>
      )}
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  columns: { flex: 1, flexDirection: "row", gap: 24, alignItems: "center" },
  leftCol: { flex: 1.25, gap: 14 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  amtBtn: {
    width: "47.5%",
    height: 76,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
    alignItems: "center",
    justifyContent: "center",
  },
  amtBtnActive: {
    backgroundColor: colors.xanhDongCo,
    borderColor: colors.xanhDongCo,
  },
  summary: { flex: 1, minHeight: 240, justifyContent: "center", gap: 12, padding: 26 },
});
