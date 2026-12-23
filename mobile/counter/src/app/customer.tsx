import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, GlassPanel, TextInput, Txt } from "@ticketbus/ui-mobile";
import { CounterShell } from "../features/common/CounterShell";
import { useCounterApi } from "../lib/counterApi";
import {
  COMPLAINT_REASON_LABELS,
  formatCounterError,
  formatDateTimeVn,
  formatVnd,
  maskPhone,
} from "../lib/counterLogic";

type ComplaintReason = keyof typeof COMPLAINT_REASON_LABELS;

/** V2 (Thông tin khách) & V7 (Thông tin khách khi khiếu nại). */
export default function CustomerScreen() {
  const router = useRouter();
  const { api, online, shift, selectedReason, activeCustomer, activeCardUid } = useCounterApi();
  const [selectedScanIds, setSelectedScanIds] = useState<string[]>([]);
  const [complaintReason, setComplaintReason] = useState<ComplaintReason>("WRONG_FARE");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  if (!shift) return <Redirect href="/open-shift" />;
  if (!activeCustomer) return <Redirect href="/home" />;

  const isLimited = Boolean(activeCustomer.limited_view);
  const cards = activeCustomer.cards ?? [];
  const activeCard =
    cards.find((c) => activeCardUid && c.uid === activeCardUid) ??
    cards.find((c) => c.status === "ACTIVE") ??
    cards[0];

  const toggleScan = (id: string) => {
    setSelectedScanIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
    setError(null);
  };

  const handleSubmitComplaint = async () => {
    if (busy || !online) return;
    if (selectedScanIds.length === 0) {
      setError("Vui lòng chọn ít nhất một lượt đi để gửi khiếu nại hộ.");
      return;
    }
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await api.createCounterComplaint({
        user_id: activeCustomer.user_id,
        reason: complaintReason,
        scan_log_ids: selectedScanIds,
        description: description.trim() || undefined,
      });
      setSuccess(`Đã gửi khiếu nại hộ (mã ${res.id.slice(0, 8)}). Trung tâm sẽ xử lý.`);
      setSelectedScanIds([]);
      setDescription("");
    } catch (err) {
      setError(formatCounterError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterShell
      title={activeCustomer.short_name}
      subtitle={
        isLimited
          ? "Chế độ nạp tiền bằng số điện thoại: chỉ hiện tên rút gọn. Lần tra cứu đã được ghi nhật ký."
          : `${maskPhone(activeCustomer.phone)}${activeCard ? ` · thẻ cuối ${activeCard.uid.slice(-4)}` : ""} · Lần tra cứu này được ghi nhật ký`
      }
      footer={
        isLimited ? (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Đổi khách" onPress={() => router.replace("/home")} />
            </View>
            <View style={{ flex: 1.5 }}>
              <Button
                label="Nạp tiền"
                disabled={!online}
                onPress={() => router.push("/topup")}
              />
            </View>
          </>
        ) : selectedReason === "COMPLAINT" ? (
          <>
            <View style={{ flex: 1 }}>
              <Button variant="outline" label="Đổi lý do" onPress={() => router.replace("/home")} />
            </View>
            <View style={{ flex: 1.5 }}>
              <Button
                label={`Gửi khiếu nại (${selectedScanIds.length} lượt)`}
                loading={busy}
                disabled={!online || busy || selectedScanIds.length === 0}
                onPress={() => void handleSubmitComplaint()}
              />
            </View>
          </>
        ) : (
          <>
            <View style={{ flex: 1.3 }}>
              <Button label="Nạp tiền" disabled={!online} onPress={() => router.push("/topup")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                variant="outline"
                label="Báo mất"
                disabled={!activeCard || activeCard.status !== "ACTIVE"}
                onPress={() => router.push("/report-lost")}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                variant="outline"
                label="Đổi thẻ lỗi"
                disabled={!activeCard || activeCard.status !== "ACTIVE"}
                onPress={() => router.push("/replace-card")}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                variant="outline"
                label="Trả thẻ"
                disabled={!online || !activeCard || activeCard.status !== "ACTIVE"}
                onPress={() => router.push("/return-card")}
              />
            </View>
          </>
        )
      }
    >
      <ScrollView contentContainerStyle={{ gap: 14, paddingBottom: 16 }}>
        {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
        {success ? <Alert tone="nhac" title="Thành công" message={success} /> : null}

        {!isLimited ? (
          <GlassPanel style={styles.summaryStrip}>
            <View style={styles.stat}>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.8 }}>
                Số dư
              </Txt>
              <Txt weight="number" size={32} color={colors.vangDong}>
                {formatVnd(activeCustomer.balance ?? 0)}
              </Txt>
            </View>
            <View style={styles.stat}>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.8 }}>
                Nợ
              </Txt>
              <Txt weight="bold" size={20} color={colors.trangNga}>
                {(activeCustomer.debt_balance ?? 0) > 0 ? formatVnd(activeCustomer.debt_balance ?? 0) : "Không"}
              </Txt>
            </View>
            <View style={styles.stat}>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.8 }}>
                Ưu đãi
              </Txt>
              <Txt weight="bold" size={18} color={colors.trangNga}>
                {activeCustomer.concession_type && activeCustomer.concession_type !== "NONE"
                  ? activeCustomer.concession_type
                  : "Không"}
              </Txt>
            </View>
            <View style={styles.stat}>
              <Txt size={13} color={colors.trangNga} style={{ opacity: 0.8 }}>
                Vé kỳ
              </Txt>
              <Txt weight="bold" size={18} color={colors.trangNga}>
                {activeCustomer.passes && activeCustomer.passes.length > 0
                  ? `${activeCustomer.passes.length} vé`
                  : "Không có"}
              </Txt>
            </View>
          </GlassPanel>
        ) : null}

        {!isLimited && cards.length > 0 ? (
          <View style={styles.section}>
            <Txt weight="bold" size={16} color={colors.muc}>
              Thẻ NFC của khách
            </Txt>
            {cards.map((c) => (
              <View key={c.id} style={styles.rowCard}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt weight="bold" size={15} color={colors.muc}>
                    Thẻ {c.uid}
                  </Txt>
                  <Txt size={13} color={colors.chuPhu}>
                    Cọc {formatVnd(c.deposit_amount)} · Trạng thái: {c.status}
                    {c.is_managed ? " · Thẻ quản lý hộ" : ""}
                  </Txt>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {selectedReason === "COMPLAINT" && !isLimited ? (
          <View style={styles.section}>
            <Txt weight="bold" size={16} color={colors.muc}>
              Chuyến gần nhất (chọn để khiếu nại hộ)
            </Txt>
            {(activeCustomer.recent_trips ?? []).length === 0 ? (
              <Alert title="Chưa có chuyến đi nào trong dữ liệu" />
            ) : (
              (activeCustomer.recent_trips ?? []).map((t) => {
                const picked = selectedScanIds.includes(t.id);
                return (
                  <Pressable
                    key={t.id}
                    style={[styles.rowCard, picked && styles.rowCardPicked]}
                    onPress={() => toggleScan(t.id)}
                  >
                    <View style={styles.routeBadge}>
                      <Txt weight="number" size={14} color={colors.vangDong}>
                        {t.route_ref || "--"}
                      </Txt>
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt weight="bold" size={15} color={colors.muc}>
                        {t.route_name || "Chuyến xe buýt"}
                      </Txt>
                      <Txt size={13} color={colors.chuPhu}>
                        {formatDateTimeVn(t.scanned_at)} · Trạm {t.board_stop_seq ?? "-"} · {t.method}
                      </Txt>
                    </View>
                    <Txt weight="number" size={16} color={colors.muc}>
                      {formatVnd(t.fare_charged)}
                    </Txt>
                  </Pressable>
                );
              })
            )}

            <View style={styles.reasonChips}>
              {(Object.keys(COMPLAINT_REASON_LABELS) as ComplaintReason[]).map((r) => (
                <Pressable
                  key={r}
                  style={[styles.chip, complaintReason === r && styles.chipActive]}
                  onPress={() => setComplaintReason(r)}
                >
                  <Txt
                    weight={complaintReason === r ? "semibold" : "medium"}
                    size={13}
                    color={complaintReason === r ? colors.trangNga : colors.muc}
                  >
                    {COMPLAINT_REASON_LABELS[r]}
                  </Txt>
                </Pressable>
              ))}
            </View>

            <TextInput
              label="Mô tả thêm (tuỳ chọn)"
              value={description}
              onChangeText={setDescription}
              multiline
            />
          </View>
        ) : null}
      </ScrollView>
    </CounterShell>
  );
}

const styles = StyleSheet.create({
  summaryStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingVertical: 18,
    gap: 12,
  },
  stat: { gap: 2 },
  section: { gap: 10 },
  rowCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  rowCardPicked: {
    borderColor: colors.xanhDongCo,
    backgroundColor: colors.khoiNen,
  },
  routeBadge: {
    minWidth: 46,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  reasonChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  chipActive: {
    backgroundColor: colors.xanhDongCo,
    borderColor: colors.xanhDongCo,
  },
});
