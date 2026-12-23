import React, { useCallback, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { ListRow, Loading } from "../features/common/parts";
import { useLoad } from "../features/common/useLoad";
import { TicketDetail } from "../features/support/TicketDetail";
import { TicketForm } from "../features/support/TicketForm";
import { useStaffApi } from "../lib/staffApi";
import { TICKET_KIND_LABELS, TICKET_STATUS_LABELS } from "../lib/staffLogic";
import { dayMonth } from "../lib/vnTime";

const tone = (status: string) => (status === "RESOLVED" ? "tot" : status === "OPEN" ? "trungTinh" : "cho");

/** Báo lỗi: danh sách yêu cầu của tôi, gửi mới, xem tiến độ. */
export default function SupportScreen() {
  const { api, online } = useStaffApi();
  const load = useCallback(async () => (await api.listStaffSupportTickets()).items, [api]);
  const { data, setData, error, loading } = useLoad(load);

  const [mode, setMode] = useState<"list" | "create" | "detail">("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = data ?? [];
  const selected = items.find((x) => x.id === selectedId) ?? null;

  if (mode === "create") {
    return (
      <StaffShell title="Báo lỗi" showBack onBack={() => setMode("list")} showTabs={false}>
        <TicketForm
          onSent={(created) => {
            setData([created, ...items]);
            setMode("list");
          }}
        />
      </StaffShell>
    );
  }

  if (mode === "detail" && selected) {
    return (
      <StaffShell
        title="Yêu cầu của tôi"
        showBack
        onBack={() => setMode("list")}
        showTabs={false}
        headerContent={<StatusBadge tone={tone(selected.status)} label={TICKET_STATUS_LABELS[selected.status]} />}
      >
        <TicketDetail
          item={selected}
          onChanged={(updated) => setData(items.map((x) => (x.id === updated.id ? updated : x)))}
        />
      </StaffShell>
    );
  }

  return (
    <StaffShell title="Báo lỗi" showBack>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={{ gap: 4 }}>
          {error ? <Alert tone="chan" title="Không tải được yêu cầu" message={error} /> : null}
          {loading && !data ? (
            <Loading />
          ) : data && items.length === 0 ? (
            <Alert title="Chưa có yêu cầu hỗ trợ nào" />
          ) : (
            items.map((t) => (
              <ListRow
                key={t.id}
                onPress={() => {
                  setSelectedId(t.id);
                  setMode("detail");
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt weight="semibold" size={15} color={colors.muc} numberOfLines={2}>
                    {t.description}
                  </Txt>
                  <Txt size={13} color={colors.chuPhu}>
                    {TICKET_KIND_LABELS[t.kind]}, {dayMonth(t.created_at)}
                  </Txt>
                </View>
                <StatusBadge tone={tone(t.status)} label={TICKET_STATUS_LABELS[t.status]} />
              </ListRow>
            ))
          )}
        </View>
        <Button label="Gửi báo lỗi mới" disabled={!online} onPress={() => setMode("create")} />
      </ScrollView>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "space-between", gap: 20, padding: 18 },
});
