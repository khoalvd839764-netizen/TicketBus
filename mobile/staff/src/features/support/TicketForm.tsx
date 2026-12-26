import React, { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StaffTicketItem } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Alert, Button, Icon, TextInput, Txt, type IconName } from "@ticketbus/ui-mobile";
import { useLoad } from "../common/useLoad";
import { useStaffApi } from "../../lib/staffApi";
import { deviceLine, formatStaffError, TICKET_KIND_LABELS, withReference } from "../../lib/staffLogic";

type TicketKind = StaffTicketItem["kind"];

const KIND_ICONS: Record<TicketKind, IconName> = { DEVICE: "phone", ACCOUNT: "user", NETWORK: "off", OTHER: "ques" };

/** TA2/TA6: gửi yêu cầu hỗ trợ; máy điền sẵn máy dùng gần nhất. */
export function TicketForm({ onSent }: { onSent: (item: StaffTicketItem) => void }) {
  const { api, online } = useStaffApi();
  const load = useCallback(() => api.getStaffMe(), [api]);
  const { data: me } = useLoad(load);
  const [kind, setKind] = useState<TicketKind>("DEVICE");
  const [desc, setDesc] = useState("");
  const [attachmentNote, setAttachmentNote] = useState("");
  const [withDevice, setWithDevice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const device = me?.last_device ?? null;

  const send = async () => {
    if (busy || !online) return;
    if (desc.trim().length < 3) {
      setError("Vui lòng mô tả lỗi (ít nhất 3 ký tự).");
      return;
    }
    const full = withReference(desc, "Mã lỗi", attachmentNote, 1000);
    if (full.over) {
      setError(`Mô tả kèm mã lỗi dài quá ${full.over} ký tự, hãy rút gọn.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSent(
        await api.createStaffSupportTicket({
          kind,
          description: full.value,
          device_id: withDevice && device ? device.id : undefined,
        }),
      );
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.top}>
        {!online ? <Alert tone="chan" title="Cần có mạng để gửi báo lỗi" /> : null}
        <Txt weight="medium" size={14} color={colors.chuPhu}>
          Lỗi về
        </Txt>
        <View style={styles.grid}>
          {(Object.keys(TICKET_KIND_LABELS) as TicketKind[]).map((k) => {
            const active = kind === k;
            const color = active ? colors.vangDong : colors.muc;
            return (
              <Pressable
                key={k}
                style={[styles.tile, active && styles.tileActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setKind(k)}
              >
                <Icon name={KIND_ICONS[k]} size={24} color={active ? colors.vangDong : colors.xanhXeBuyt} />
                <Txt weight="semibold" size={14} color={color}>
                  {k === "DEVICE" && device?.kind === "COUNTER" ? "Máy quầy" : TICKET_KIND_LABELS[k]}
                </Txt>
              </Pressable>
            );
          })}
        </View>
        {device ? (
          <View style={{ gap: 6 }}>
            <Txt weight="medium" size={14} color={colors.chuPhu}>
              Máy
            </Txt>
            <Pressable style={styles.device} onPress={() => setWithDevice((v) => !v)}>
              <Txt weight="medium" size={16} color={withDevice ? colors.muc : colors.chuPhu} style={{ flex: 1 }}>
                {withDevice ? deviceLine(device) : "Không liên quan máy nào"}
              </Txt>
              <Icon name={withDevice ? "x" : "plus"} size={18} color={colors.chuPhu} />
            </Pressable>
          </View>
        ) : null}
        <TextInput label="Mô tả" value={desc} onChangeText={setDesc} multiline maxLength={1000} />
        <TextInput
          label="Mã lỗi hiện trên máy (tùy chọn)"
          placeholder="Ví dụ: DEVICE_REVOKED"
          value={attachmentNote}
          onChangeText={setAttachmentNote}
        />
        <Alert
          title={
            me?.open_shift
              ? "Bạn đang trong ca, IT sẽ thấy yêu cầu này trước."
              : "Gửi khi đang trong ca thì IT sẽ thấy yêu cầu trước."
          }
        />
        {error ? <Alert tone="chan" title="Không gửi được" message={error} /> : null}
      </View>
      <Button label="Gửi cho IT đơn vị" loading={busy} disabled={!online || busy} onPress={() => void send()} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "space-between", gap: 20, padding: 18 },
  top: { gap: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: {
    flexGrow: 1,
    flexBasis: "45%",
    minHeight: 80,
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
  },
  tileActive: { backgroundColor: colors.xanhDongCo, borderColor: colors.xanhDongCo },
  device: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 54,
    paddingHorizontal: 16,
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
  },
});
