import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { StaffAppAbsenceItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { ListRow, Loading } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { AbsenceDetail } from "../features/absences/AbsenceDetail";
import { AbsenceForm } from "../features/absences/AbsenceForm";
import { useStaffApi } from "../lib/staffApi";
import { ABSENCE_KIND_LABELS, ABSENCE_STATUS_LABELS, ABSENCE_STATUS_TONES, formatStaffError } from "../lib/staffLogic";
import { dayMonth } from "../lib/vnTime";

/** T1/T6/T11: danh sách đơn nghỉ, mở chi tiết hoặc soạn đơn mới. */
export default function AbsencesScreen() {
  const { api, online } = useStaffApi();
  const load = useCallback(async () => (await api.listStaffAbsences()).items, [api]);
  const { data, setData, error, loading } = useLoad(load);

  const [mode, setMode] = useState<"list" | "create" | "detail">("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const items = data ?? [];
  const selected = items.find((x) => x.id === selectedId) ?? null;

  const openForm = () => {
    setInfo(null);
    setMode("create");
  };

  const withdraw = async (id: string) => {
    if (busy || !online) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await api.withdrawStaffAbsence(id);
      setData(items.map((x) => (x.id === id ? updated : x)));
    } catch (err) {
      setActionError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  if (mode === "create") {
    return (
      <StaffShell title="Xin nghỉ" showBack onBack={() => setMode("list")} showTabs={false}>
        <AbsenceForm
          onSent={(created: StaffAppAbsenceItem) => {
            setData([created, ...items]);
            setInfo("Đã gửi đơn xin nghỉ. Quản lý đơn vị sẽ duyệt.");
            setMode("list");
          }}
        />
      </StaffShell>
    );
  }

  if (mode === "detail" && selected) {
    return (
      <StaffShell
        title={`Đơn nghỉ ${dayMonth(selected.from_date)}`}
        showBack
        onBack={() => setMode("list")}
        showTabs={false}
        headerContent={
          <StatusBadge tone={ABSENCE_STATUS_TONES[selected.status]} label={ABSENCE_STATUS_LABELS[selected.status]} />
        }
      >
        <AbsenceDetail
          item={selected}
          busy={busy}
          online={online}
          error={actionError}
          onWithdraw={() => void withdraw(selected.id)}
          onNew={openForm}
        />
      </StaffShell>
    );
  }

  return (
    <StaffShell title="Xin nghỉ">
      <ScrollView contentContainerStyle={styles.body}>
        <View style={{ gap: 4 }}>
          {info ? <Alert title={info} /> : null}
          {!online ? <Alert tone="chan" title="Cần có mạng để xem và gửi đơn nghỉ" /> : null}
          {error ? <Alert tone="chan" title="Không tải được đơn nghỉ" message={error} /> : null}
          {loading && !data ? (
            <Loading />
          ) : data && items.length === 0 ? (
            <Alert title="Chưa có đơn xin nghỉ nào" />
          ) : (
            items.map((a) => (
              <ListRow
                key={a.id}
                onPress={() => {
                  setSelectedId(a.id);
                  setActionError(null);
                  setMode("detail");
                }}
              >
                <Txt weight="number" size={28} color={colors.muc}>
                  {dayMonth(a.from_date)}
                </Txt>
                <View style={{ flex: 1 }}>
                  <Txt size={16} color={colors.muc}>
                    {ABSENCE_KIND_LABELS[a.kind]}
                  </Txt>
                  {a.to_date !== a.from_date || a.urgent ? (
                    <Txt size={13} color={colors.chuPhu}>
                      {[a.to_date !== a.from_date ? `đến ${dayMonth(a.to_date)}` : null, a.urgent ? "Gấp" : null]
                        .filter(Boolean)
                        .join(", ")}
                    </Txt>
                  ) : null}
                </View>
                <StatusBadge tone={ABSENCE_STATUS_TONES[a.status]} label={ABSENCE_STATUS_LABELS[a.status]} />
              </ListRow>
            ))
          )}
        </View>
        <Button label="Tạo đơn xin nghỉ" disabled={!online} onPress={openForm} />
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "space-between", gap: 20, padding: 18 },
});
