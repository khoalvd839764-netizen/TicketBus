import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StaffTicketItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import {
  canReopenTicket,
  formatShortDate,
  formatStaffError,
  formatTimeVn,
  TICKET_KIND_LABELS,
  TICKET_STATUS_LABELS,
} from "../lib/staffLogic";

type TicketKind = keyof typeof TICKET_KIND_LABELS;

/** TA2/TA3/TA6/TA7: Báo lỗi, theo dõi tiến độ & mở lại trong 24 giờ. */
export default function SupportScreen() {
  const { api, online } = useStaffApi();

  const [mode, setMode] = useState<"list" | "create" | "detail">("list");
  const [items, setItems] = useState<StaffTicketItem[]>([]);
  const [selected, setSelected] = useState<StaffTicketItem | null>(null);
  const [kind, setKind] = useState<TicketKind>("DEVICE");
  const [desc, setDesc] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listStaffSupportTickets();
      setItems(res.items);
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (busy || !online) return;
    if (desc.trim().length < 3) {
      setError("Vui lòng mô tả lỗi (ít nhất 3 ký tự).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createStaffSupportTicket({ kind, description: desc.trim() });
      setItems((cur) => [created, ...cur]);
      setDesc("");
      setMode("list");
      setInfo("Đã gửi yêu cầu hỗ trợ cho IT đơn vị.");
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReopen = async (id: string) => {
    if (busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.reopenStaffSupportTicket(id, reopenReason.trim() || undefined);
      setItems((cur) => cur.map((x) => (x.id === id ? updated : x)));
      setSelected(updated);
      setReopenReason("");
      setInfo("Đã mở lại yêu cầu hỗ trợ.");
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  const tone = (st: StaffTicketItem["status"]) =>
    st === "RESOLVED" || st === "CLOSED" ? "tot" : st === "IN_PROGRESS" ? "cho" : "trungTinh";

  if (mode === "create") {
    return (
      <StaffShell title="Báo lỗi" showBack>
        <ScrollView contentContainerStyle={styles.body}>
          {!online ? <Alert tone="chan" title="Cần có mạng để gửi báo lỗi" /> : null}
          {error ? <Alert tone="chan" title="Không gửi được" message={error} /> : null}

          <View style={styles.chipRow}>
            {(Object.keys(TICKET_KIND_LABELS) as TicketKind[]).map((k) => (
              <Pressable
                key={k}
                style={[styles.chip, kind === k && styles.chipActive]}
                onPress={() => setKind(k)}
              >
                <Txt weight="semibold" size={13} color={kind === k ? colors.trangNga : colors.muc}>
                  {TICKET_KIND_LABELS[k]}
                </Txt>
              </Pressable>
            ))}
          </View>

          <TextInput label="Mô tả lỗi" value={desc} onChangeText={setDesc} multiline />
          <Button
            label="Gửi cho IT đơn vị"
            loading={busy}
            disabled={!online || busy}
            onPress={() => void handleCreate()}
          />
          <Button variant="outline" label="Quay lại" disabled={busy} onPress={() => setMode("list")} />
        </ScrollView>
      </StaffShell>
    );
  }

  if (mode === "detail" && selected) {
    const reopenable = canReopenTicket(selected);
    return (
      <StaffShell title="Yêu cầu của tôi" showBack>
        <ScrollView contentContainerStyle={styles.body}>
          <StatusBadge tone={tone(selected.status)} label={TICKET_STATUS_LABELS[selected.status]} />
          {info ? <Alert title={info} /> : null}
          {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}

          <View style={styles.detailBox}>
            <Txt weight="bold" size={16} color={colors.muc}>
              {selected.description}
            </Txt>
            <Txt size={13} color={colors.chuPhu}>
              Loại: {TICKET_KIND_LABELS[selected.kind]} · Gửi lúc {formatShortDate(selected.created_at)}{" "}
              {formatTimeVn(selected.created_at)}
            </Txt>
            {selected.resolution ? (
              <Alert title="Kết quả xử lý từ IT" message={selected.resolution} />
            ) : null}
          </View>

          {reopenable ? (
            <View style={{ gap: 10 }}>
              <TextInput
                label="Lý do mở lại (tuỳ chọn)"
                value={reopenReason}
                onChangeText={setReopenReason}
              />
              <Button
                variant="outline"
                label="Mở lại yêu cầu (trong 24 giờ)"
                loading={busy}
                disabled={!online || busy}
                onPress={() => void handleReopen(selected.id)}
              />
            </View>
          ) : null}

          <Button variant="soft" label="Quay lại danh sách" onPress={() => setMode("list")} />
        </ScrollView>
      </StaffShell>
    );
  }

  return (
    <StaffShell title="Báo lỗi & Hỗ trợ" showBack>
      <ScrollView contentContainerStyle={styles.body}>
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone="chan" title="Không tải được yêu cầu" message={error} /> : null}

        {loading ? (
          <ActivityIndicator size="large" color={colors.xanhXeBuyt} />
        ) : items.length === 0 ? (
          <Alert title="Chưa có yêu cầu hỗ trợ nào" />
        ) : (
          items.map((t) => (
            <Pressable
              key={t.id}
              style={styles.row}
              onPress={() => {
                setSelected(t);
                setError(null);
                setInfo(null);
                setMode("detail");
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Txt weight="semibold" size={15} color={colors.muc}>
                  {t.description}
                </Txt>
                <Txt size={12} color={colors.chuPhu}>
                  {TICKET_KIND_LABELS[t.kind]} · {formatShortDate(t.created_at)}
                </Txt>
              </View>
              <StatusBadge tone={tone(t.status)} label={TICKET_STATUS_LABELS[t.status]} />
            </Pressable>
          ))
        )}

        <Button
          label="Gửi báo lỗi mới"
          disabled={!online}
          onPress={() => {
            setError(null);
            setInfo(null);
            setMode("create");
          }}
        />
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { padding: 18, gap: 12, paddingBottom: 24 },
  chipRow: { flexDirection: "row", gap: 8 },
  chip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.duongKe,
    alignItems: "center",
    backgroundColor: colors.trangNga,
  },
  chipActive: {
    backgroundColor: colors.xanhXeBuyt,
    borderColor: colors.xanhXeBuyt,
  },
  detailBox: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: colors.khoiNen,
    gap: 8,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
});
