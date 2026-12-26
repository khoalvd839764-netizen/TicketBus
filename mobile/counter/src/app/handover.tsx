import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect } from "expo-router";
import type { CounterPendingHandoverItem, CounterReceiveCashResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, RouteBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NumPad } from "../features/common/NumPad";
import { Row } from "../features/common/parts";
import { useCounterApi } from "../lib/counterApi";
import { appendKeypad, formatCounterError, formatTimeVn, formatVnd, isMoneyActionEnabled, parseVndInput } from "../lib/counterLogic";
import { diffHeadline } from "../lib/moneyOps";

/** U2 (nhận bàn giao: đếm trước) và U3 (kết quả). */
export default function HandoverScreen() {
  const { api, online, shift, runMoney } = useCounterApi();

  const [items, setItems] = useState<CounterPendingHandoverItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CounterPendingHandoverItem | null>(null);
  const [cashRaw, setCashRaw] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CounterReceiveCashResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const hasShift = Boolean(shift);

  const loadPending = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listCounterPendingHandover();
      setItems(res.items);
      setSelected((cur) => res.items.find((x) => x.id === cur?.id) ?? res.items[0] ?? null);
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  // Ghi chú thuộc về ca đang chọn: đổi ca thì xóa
  useEffect(() => setNote(""), [selected?.id]);

  useFocusEffect(
    useCallback(() => {
      if (hasShift) void loadPending();
    }, [hasShift, loadPending]),
  );

  if (!shift) return <Redirect href="/open-shift" />;

  const counted = parseVndInput(cashRaw);
  const canConfirm = isMoneyActionEnabled(online, true, busy) && selected !== null && cashRaw !== "";

  const confirm = async () => {
    if (!canConfirm || !selected) return;
    setBusy(true);
    setError(null);
    const outcome = await runMoney(`Nhận tiền ca của ${selected.staff_name ?? selected.slip_code}`, {
      kind: "RECEIVE",
      shiftId: selected.id,
      body: { received_cash: counted, ...(note.trim() ? { note: note.trim() } : {}) },
    });
    if (outcome.status === "done") setResult(outcome.result);
    else if (outcome.status === "failed") setError(formatCounterError(outcome.error));
    setBusy(false);
  };

  if (result && selected) {
    return (
      <CounterShell
        title={`Đã nhận tiền từ ${selected.staff_name || "nhân viên"}`}
        subtitle={`${selected.route_ref ? `Tuyến ${selected.route_ref}` : `Phiếu ${result.slip_code}`}, ${formatTimeVn(selected.opened_at)} đến ${formatTimeVn(selected.closed_at)}`}
        footer={
          <View style={{ flex: 1 }}>
            <Button
              label="Nhận ca khác"
              onPress={() => {
                setResult(null);
                setCashRaw("");
                void loadPending();
              }}
            />
          </View>
        }
      >
        <ScrollView contentContainerStyle={{ gap: 14 }}>
          <GlassPanel drum style={styles.hero}>
            <Txt weight="number" size={46} color={colors.vangDong}>
              {diffHeadline(result.difference)}
            </Txt>
            <Txt size={15} color={colors.trangNga}>
              {result.status === "RECONCILED" ? "Đã đối soát khớp" : "Đã gửi cho Quản lý đơn vị xử lý"}
            </Txt>
          </GlassPanel>
          <Row label="Số phải nộp" value={formatVnd(result.expected_cash)} />
          <Row label="Bạn đếm được" value={formatVnd(result.received_cash)} />
          <Row label="Cộng vào tiền ca của bạn" value={formatVnd(result.received_cash)} />
          {result.force_closed ? <Alert title="Ca này bị đóng cưỡng bức nên luôn chuyển Lệch để Quản lý xem." /> : null}
          {result.chain_flag_open ? <Alert title="Máy của ca này còn cờ nghi vấn chuỗi sự kiện chưa kết luận." /> : null}
        </ScrollView>
      </CounterShell>
    );
  }

  return (
    <CounterShell
      title="Nhận tiền ca xe"
      subtitle="Chọn ca trong danh sách, đếm tiền trước. Số phải nộp chỉ hiện sau khi xác nhận."
      footer={
        <>
          <View style={{ flex: 1.1 }}>
            <Button variant="outline" label="Tải lại danh sách" disabled={loading || busy} onPress={() => void loadPending()} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={!selected ? "Chọn ca bàn giao" : cashRaw === "" ? "Nhập số đếm được" : `Xác nhận ${formatVnd(counted)}`}
              loading={busy}
              disabled={!canConfirm}
              onPress={() => void confirm()}
            />
          </View>
        </>
      }
    >
      {error ? <Alert tone="chan" title="Không thực hiện được" message={error} /> : null}

      {loading ? (
        <ActivityIndicator size="large" color={colors.xanhDongCo} />
      ) : items.length === 0 ? (
        <Alert title="Không có ca nào đang chờ bàn giao" />
      ) : (
        <View style={styles.columns}>
          <ScrollView style={{ flex: 1.1 }} contentContainerStyle={{ gap: 10 }}>
            {items.map((item) => {
              const active = selected?.id === item.id;
              return (
                <Pressable
                  key={item.id}
                  disabled={busy}
                  style={[styles.item, active && styles.itemActive]}
                  onPress={() => {
                    setSelected(item);
                    setCashRaw("");
                    setError(null);
                  }}
                >
                  <RouteBadge refCode={item.route_ref ?? "Quầy"} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt weight="bold" size={16} color={colors.muc}>
                      {item.staff_name || item.slip_code}
                    </Txt>
                    <Txt size={13} color={colors.chuPhu}>
                      {formatTimeVn(item.opened_at)} đến {formatTimeVn(item.closed_at)}
                    </Txt>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 10 }}>
            <GlassPanel style={styles.countBox}>
              <Txt size={14} color={colors.trangNga}>
                Bạn đếm được
              </Txt>
              <Txt weight="number" size={38} color={colors.vangDong}>
                {formatVnd(counted)}
              </Txt>
            </GlassPanel>
            <NumPad disabled={busy} onPreset={setCashRaw} onKey={(k) => setCashRaw((cur) => appendKeypad(cur, k, 9))} />
            <TextInput
              label="Ghi chú bàn giao / lý do lệch tiền (tùy chọn)"
              placeholder="Ví dụ: Tiếp viên báo rơi tiền lẻ, chờ Quản lý xác minh..."
              value={note}
              onChangeText={setNote}
            />
            <Txt weight="semibold" size={13} color={colors.chuPhu}>
              Xác nhận rồi thì không sửa được.
            </Txt>
          </ScrollView>
        </View>
      )}
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: "row", gap: 22 },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.duongKe,
  },
  itemActive: { borderColor: colors.xanhXeBuyt, borderWidth: 2, backgroundColor: colors.khoiNen },
  countBox: { padding: 20, gap: 4 },
  hero: { padding: 28, gap: 8, minHeight: 170, justifyContent: "center" },
});
