import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StaffAppAbsenceItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { useStaffApi } from "../lib/staffApi";
import {
  ABSENCE_KIND_LABELS,
  ABSENCE_STATUS_LABELS,
  affectedShiftsForRange,
  canWithdrawAbsence,
  formatShortDate,
  formatStaffError,
  formatTimeVn,
  todayIso,
} from "../lib/staffLogic";

type AbsenceKind = keyof typeof ABSENCE_KIND_LABELS;

/** T1–T12: Đơn xin nghỉ — hiện ca bị ảnh hưởng trước khi gửi; rút đơn đang chờ. */
export default function AbsencesScreen() {
  const { api, online, shifts } = useStaffApi();

  const [mode, setMode] = useState<"list" | "create" | "detail">("list");
  const [items, setItems] = useState<StaffAppAbsenceItem[]>([]);
  const [selected, setSelected] = useState<StaffAppAbsenceItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [kind, setKind] = useState<AbsenceKind>("ANNUAL");
  const [fromDate, setFromDate] = useState(todayIso());
  const [toDate, setToDate] = useState(todayIso());
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listStaffAbsences();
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

  const affected = affectedShiftsForRange(shifts, fromDate.trim(), toDate.trim());

  const handleCreate = async () => {
    if (busy || !online) return;
    if (!reason.trim() || reason.trim().length < 3) {
      setError("Vui lòng nhập lý do (ít nhất 3 ký tự).");
      return;
    }
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const created = await api.createStaffAbsence({
        from_date: fromDate.trim(),
        to_date: toDate.trim(),
        kind,
        reason: reason.trim(),
      });
      setItems((cur) => [created, ...cur]);
      setReason("");
      setMode("list");
      setInfo("Đã gửi đơn xin nghỉ. Quản lý đơn vị sẽ duyệt.");
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleWithdraw = async (id: string) => {
    if (busy || !online) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.withdrawStaffAbsence(id);
      setItems((cur) => cur.map((x) => (x.id === id ? updated : x)));
      setSelected(updated);
      setInfo("Đã rút đơn xin nghỉ.");
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  const statusTone = (st: StaffAppAbsenceItem["status"]) =>
    st === "APPROVED" ? "tot" : st === "REJECTED" ? "xau" : st === "PENDING" ? "cho" : "trungTinh";

  if (mode === "create") {
    return (
      <StaffShell title="Tạo đơn xin nghỉ" showBack>
        <ScrollView contentContainerStyle={styles.body}>
          {!online ? <Alert tone="chan" title="Cần có mạng để gửi đơn xin nghỉ" /> : null}
          {error ? <Alert tone="chan" title="Không gửi được đơn" message={error} /> : null}

          <Txt weight="semibold" size={14} color={colors.chuPhu}>
            Loại nghỉ
          </Txt>
          <View style={styles.chipRow}>
            {(Object.keys(ABSENCE_KIND_LABELS) as AbsenceKind[]).map((k) => (
              <Pressable
                key={k}
                style={[styles.chip, kind === k && styles.chipActive]}
                onPress={() => setKind(k)}
              >
                <Txt weight="semibold" size={13} color={kind === k ? colors.trangNga : colors.muc}>
                  {ABSENCE_KIND_LABELS[k]}
                </Txt>
              </Pressable>
            ))}
          </View>

          <TextInput label="Từ ngày (YYYY-MM-DD)" value={fromDate} onChangeText={setFromDate} />
          <TextInput label="Đến ngày (YYYY-MM-DD)" value={toDate} onChangeText={setToDate} />
          <TextInput label="Lý do" value={reason} onChangeText={setReason} multiline />

          {affected.length > 0 ? (
            <Alert
              title={`${affected.length} ca bị ảnh hưởng`}
              message={`${affected
                .map(
                  (s) =>
                    `${formatShortDate(s.work_date)} ${formatTimeVn(s.start_at)}–${formatTimeVn(s.end_at)}${
                      s.route_ref ? ` tuyến ${s.route_ref}` : ""
                    }`,
                )
                .join("; ")}. Vẫn là ca của bạn cho đến khi được duyệt.`}
            />
          ) : (
            <Alert title="Không có ca nào trong lịch đã tải trùng khoảng ngày này." />
          )}

          <Button label="Gửi đơn" loading={busy} disabled={!online || busy} onPress={() => void handleCreate()} />
          <Button variant="outline" label="Quay lại danh sách" disabled={busy} onPress={() => setMode("list")} />
        </ScrollView>
      </StaffShell>
    );
  }

  if (mode === "detail" && selected) {
    return (
      <StaffShell title={`Đơn nghỉ ${formatShortDate(selected.from_date)}`} showBack>
        <ScrollView contentContainerStyle={styles.body}>
          <StatusBadge tone={statusTone(selected.status)} label={ABSENCE_STATUS_LABELS[selected.status]} />
          {info ? <Alert title={info} /> : null}
          {error ? <Alert tone="chan" title="Lỗi" message={error} /> : null}
          <View style={styles.detailBox}>
            <Txt size={14} color={colors.chuPhu}>
              Loại: {ABSENCE_KIND_LABELS[selected.kind]}
            </Txt>
            <Txt size={14} color={colors.chuPhu}>
              Từ {formatShortDate(selected.from_date)} đến {formatShortDate(selected.to_date)}
            </Txt>
            <Txt size={15} color={colors.muc}>
              Lý do: {selected.reason}
            </Txt>
            {selected.reject_reason ? (
              <Alert tone="chan" title="Lý do từ chối" message={selected.reject_reason} />
            ) : null}
          </View>
          {selected.status === "PENDING" ? (
            <Alert title="Chưa được duyệt thì bạn vẫn phải đi làm ca này." />
          ) : null}
          {canWithdrawAbsence(selected.status) ? (
            <Button
              variant="outline"
              label="Rút đơn"
              loading={busy}
              disabled={!online || busy}
              onPress={() => void handleWithdraw(selected.id)}
            />
          ) : null}
          <Button variant="soft" label="Quay lại danh sách" onPress={() => setMode("list")} />
        </ScrollView>
      </StaffShell>
    );
  }

  return (
    <StaffShell title="Xin nghỉ">
      <ScrollView contentContainerStyle={styles.body}>
        {info ? <Alert title={info} /> : null}
        {error ? <Alert tone="chan" title="Không tải được đơn nghỉ" message={error} /> : null}

        {loading ? (
          <ActivityIndicator size="large" color={colors.xanhXeBuyt} />
        ) : items.length === 0 ? (
          <Alert title="Chưa có đơn xin nghỉ nào" />
        ) : (
          items.map((a) => (
            <Pressable
              key={a.id}
              style={styles.row}
              onPress={() => {
                setSelected(a);
                setError(null);
                setInfo(null);
                setMode("detail");
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Txt weight="number" size={17} color={colors.muc}>
                  {formatShortDate(a.from_date)}
                  {a.to_date !== a.from_date ? ` – ${formatShortDate(a.to_date)}` : ""}
                </Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {ABSENCE_KIND_LABELS[a.kind]}
                  {a.urgent ? " · Gấp" : ""}
                </Txt>
              </View>
              <StatusBadge tone={statusTone(a.status)} label={ABSENCE_STATUS_LABELS[a.status]} />
            </Pressable>
          ))
        )}

        <Button
          label="Tạo đơn xin nghỉ"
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
