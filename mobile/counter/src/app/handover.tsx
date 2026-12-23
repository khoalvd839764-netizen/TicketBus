import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect } from "expo-router";
import type { CounterPendingHandoverItem, CounterReceiveCashResponse } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { NumPad } from "../features/common/NumPad";
import { useCounterApi } from "../lib/counterApi";
import {
  appendKeypad,
  formatCounterError,
  formatTimeVn,
  formatVnd,
  isMoneyActionEnabled,
  parseVndInput,
} from "../lib/counterLogic";

/** U2 (Nhận bàn giao: đếm trước) & U3 (Kết quả bàn giao). */
export default function HandoverScreen() {
  const { api, online, shift, setShift } = useCounterApi();

  const [items, setItems] = useState<CounterPendingHandoverItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CounterPendingHandoverItem | null>(null);
  const [cashRaw, setCashRaw] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CounterReceiveCashResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPending = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listCounterPendingHandover();
      setItems(res.items);
      setSelected((cur) => (cur ? (res.items.find((x) => x.id === cur.id) ?? res.items[0] ?? null) : (res.items[0] ?? null)));
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (shift) void loadPending();
  }, [loadPending, shift]);

  if (!shift) return <Redirect href="/open-shift" />;

  const countedCash = parseVndInput(cashRaw);

  const handleConfirm = async () => {
    if (!selected || busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.receiveCounterCash(selected.id, { received_cash: countedCash });
      setResult(res);
      setShift({ ...shift, cash_collected: res.counter_shift_cash });
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  if (result && selected) {
    const diff = result.difference;
    const headline =
      diff === 0 ? "Khớp" : diff < 0 ? `Thiếu ${formatVnd(Math.abs(diff))}` : `Thừa ${formatVnd(diff)}`;
    return (
      <CounterShell
        title={`Đã nhận tiền từ ${selected.staff_name || "nhân viên"}`}
        subtitle={`${selected.route_ref ? `Tuyến ${selected.route_ref}` : `Phiếu ${result.slip_code}`} · ${formatTimeVn(selected.opened_at)} đến ${formatTimeVn(selected.closed_at)}`}
        footer={
          <Button
            label="Nhận ca khác"
            onPress={() => {
              setResult(null);
              setCashRaw("");
              void loadPending();
            }}
          />
        }
      >
        <GlassPanel style={styles.hero}>
          <Txt weight="number" size={44} color={colors.vangDong}>
            {headline}
          </Txt>
          <Txt size={15} color={colors.trangNga}>
            {result.status === "RECONCILED"
              ? "Đã đối soát khớp."
              : "Đã ghi nhận lệch và gửi Quản lý đơn vị xử lý."}
          </Txt>
        </GlassPanel>

        <View style={styles.table}>
          <ResultRow label="Số phải nộp" value={formatVnd(result.expected_cash)} />
          <ResultRow label="Bạn đếm được" value={formatVnd(result.received_cash)} />
          <ResultRow label="Cộng vào tiền ca của bạn" value={formatVnd(result.received_cash)} />
        </View>
        {result.force_closed ? (
          <Alert title="Ca này đã bị đóng cưỡng bức nên luôn chuyển trạng thái Lệch để Quản lý duyệt." />
        ) : null}
        {result.chain_flag_open ? (
          <Alert title="Thiết bị còn cờ nghi vấn chuỗi sự kiện chưa kết luận." />
        ) : null}
      </CounterShell>
    );
  }

  return (
    <CounterShell
      title="Nhận tiền ca xe"
      subtitle="Chọn ca chờ bàn giao và tự đếm tiền trước. Số phải nộp chỉ hiện sau khi xác nhận."
      footer={
        <>
          <View style={{ flex: 1 }}>
            <Button variant="outline" label="Tải lại" disabled={loading || busy} onPress={() => void loadPending()} />
          </View>
          <View style={{ flex: 1.6 }}>
            <Button
              label={selected ? `Xác nhận ${formatVnd(countedCash)}` : "Chọn ca bàn giao"}
              loading={busy}
              disabled={!isMoneyActionEnabled(online, Boolean(shift), busy) || !selected}
              onPress={() => void handleConfirm()}
            />
          </View>
        </>
      }
    >
      {error ? <Alert tone="chan" title="Không tải được / lỗi xác nhận" message={error} /> : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.xanhDongCo} />
        </View>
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
                  style={[styles.itemCard, active && styles.itemCardActive]}
                  onPress={() => {
                    setSelected(item);
                    setCashRaw("");
                    setError(null);
                  }}
                >
                  <View style={styles.badge}>
                    <Txt weight="number" size={14} color={colors.vangDong}>
                      {item.route_ref || "QUẦY"}
                    </Txt>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt weight="bold" size={16} color={colors.muc}>
                      {item.staff_name || item.slip_code}
                    </Txt>
                    <Txt size={13} color={colors.chuPhu}>
                      {formatTimeVn(item.opened_at)} đến {formatTimeVn(item.closed_at)} · {item.slip_code}
                    </Txt>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.rightCol}>
            <GlassPanel style={styles.countBox}>
              <Txt size={14} color={colors.trangNga} style={{ opacity: 0.85 }}>
                Bạn đếm được
              </Txt>
              <Txt weight="number" size={38} color={colors.vangDong}>
                {formatVnd(countedCash)}
              </Txt>
            </GlassPanel>
            <NumPad
              disabled={busy}
              onKey={(k) => setCashRaw((cur) => appendKeypad(cur, k, 9))}
            />
            <Txt size={12} color={colors.chuPhu}>
              Xác nhận rồi thì không sửa được.
            </Txt>
          </View>
        </View>
      )}
    </CounterShell>
  );
}

function ResultRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Txt size={15} color={colors.chuPhu}>
        {label}
      </Txt>
      <Txt weight="number" size={16} color={colors.muc}>
        {value}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  columns: { flex: 1, flexDirection: "row", gap: 22 },
  itemCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  itemCardActive: { borderColor: colors.xanhDongCo, backgroundColor: colors.khoiNen },
  badge: {
    minWidth: 52,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  rightCol: { flex: 1, gap: 10 },
  countBox: { padding: 20, gap: 4 },
  hero: { padding: 28, gap: 8 },
  table: { gap: 10, paddingVertical: 4 },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
});
