import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import type { StaffAppAbsenceItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Icon, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../../features/common/StaffShell";
import { Card, DateTile, ListRow, Loading, Message, Note, StaffScroll } from "../../features/common/parts";
import { useLoad } from "../../features/common/useLoad";
import { AbsenceDetail } from "../../features/absences/AbsenceDetail";
import { AbsenceForm } from "../../features/absences/AbsenceForm";
import { useStaffApi } from "../../lib/staffApi";
import { ABSENCE_KIND_LABELS, ABSENCE_STATUS_LABELS, ABSENCE_STATUS_TONES, formatStaffError } from "../../lib/staffLogic";
import { dayMonth, WEEKDAY_SHORT, weekdayIndex } from "../../lib/vnTime";

/** T1/T6/T11: danh sách đơn nghỉ, mở chi tiết hoặc soạn đơn mới. */
export default function AbsencesScreen() {
  const { api, online } = useStaffApi();
  const load = useCallback(async () => (await api.listStaffAbsences()).items, [api]);
  const { data, setData, error, loading, reload } = useLoad(load);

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
      <StaffShell title="Xin nghỉ" showBack onBack={() => setMode("list")} showTabs={false} sheet>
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
        sheet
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

  const pending = items.filter((a) => a.status === "PENDING");
  const answered = items.filter((a) => a.status !== "PENDING");
  const row = (a: StaffAppAbsenceItem) => (
    <ListRow
      key={a.id}
      onPress={() => {
        setSelectedId(a.id);
        setActionError(null);
        setMode("detail");
      }}
    >
      <DateTile top={WEEKDAY_SHORT[weekdayIndex(a.from_date)]} value={dayMonth(a.from_date)} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt weight="semibold" size={15}>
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
      <View style={{ alignSelf: "center" }}><StatusBadge tone={ABSENCE_STATUS_TONES[a.status]} label={ABSENCE_STATUS_LABELS[a.status]} /></View>
      <Icon name="chev" size={18} color={colors.chuPhu} />
    </ListRow>
  );

  return (
    <StaffShell title="Xin nghỉ">
      <StaffScroll>
        {info ? <Alert title={info} /> : null}
        {!online ? <Alert tone="chan" title="Cần có mạng để xem và gửi đơn nghỉ" /> : null}
        {error ? (
          <Message icon="warn" title="Không tải được đơn nghỉ" message={error} actionLabel="Thử lại" onAction={() => void reload()} />
        ) : null}
        {loading && !data ? (
          <Loading />
        ) : data && items.length === 0 ? (
          <Message icon="doc" title="Chưa có đơn xin nghỉ nào" message="Đơn bạn gửi và câu trả lời sẽ hiện ở đây." />
        ) : (
          <>
            {pending.length > 0 ? <Card title="Đang chờ duyệt">{pending.map(row)}</Card> : null}
            {answered.length > 0 ? <Card title="Đã trả lời">{answered.map(row)}</Card> : null}
          </>
        )}
        <Note text="Đơn chưa được duyệt thì ca vẫn là của bạn." />
        <View style={styles.footer}>
          <Button label="Tạo đơn xin nghỉ" variant="accent" disabled={!online} onPress={openForm} />
        </View>
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  footer: { flexGrow: 1, justifyContent: "flex-end" },
});
