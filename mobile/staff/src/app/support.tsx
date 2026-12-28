import React, { useCallback, useState } from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Icon, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { StaffShell } from "../features/common/StaffShell";
import { Card, ListRow, Loading, Message, StaffScroll } from "../features/common/parts";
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
  const { data, setData, error, loading, reload } = useLoad(load);

  const [mode, setMode] = useState<"list" | "create" | "detail">("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const items = data ?? [];
  const selected = items.find((x) => x.id === selectedId) ?? null;

  if (mode === "create") {
    return (
      <StaffShell title="Báo lỗi" showBack onBack={() => setMode("list")} showTabs={false} sheet>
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
        sheet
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
      <StaffScroll>
        {!online ? <Alert tone="chan" title="Cần có mạng để gửi báo lỗi" /> : null}
        {error ? (
          <Message icon="warn" title="Không tải được yêu cầu" message={error} actionLabel="Thử lại" onAction={() => void reload()} />
        ) : null}
        {loading && !data ? (
          <Loading />
        ) : data && items.length === 0 ? (
          <Message icon="phone" title="Chưa có yêu cầu hỗ trợ nào" message="Máy hỏng hay không đăng nhập được thì gửi cho IT đơn vị ở đây." />
        ) : items.length > 0 ? (
          <Card title="Yêu cầu của tôi">
            {items.map((t) => (
              <ListRow
                key={t.id}
                onPress={() => {
                  setSelectedId(t.id);
                  setMode("detail");
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt weight="semibold" size={15} numberOfLines={2}>
                    {t.description}
                  </Txt>
                  <Txt size={13} color={colors.chuPhu}>
                    {TICKET_KIND_LABELS[t.kind]}, {dayMonth(t.created_at)}
                  </Txt>
                </View>
                <View style={{ alignSelf: "center" }}><StatusBadge tone={tone(t.status)} label={TICKET_STATUS_LABELS[t.status]} /></View>
                <Icon name="chev" size={18} color={colors.chuPhu} />
              </ListRow>
            ))}
          </Card>
        ) : null}
        <View style={styles.footer}>
          <Button label="Gửi báo lỗi mới" variant="accent" disabled={!online} onPress={() => setMode("create")} />
        </View>
      </StaffScroll>
    </StaffShell>
  );
}

const styles = StyleSheet.create({
  footer: { flexGrow: 1, justifyContent: "flex-end" },
});
