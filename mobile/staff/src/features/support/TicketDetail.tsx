import React, { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { StaffTicketItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { AttachmentPicker, discardLocalAttachment, type LocalAttachment } from "../common/AttachmentPicker";
import { AttachmentViewer } from "../common/AttachmentViewer";
import { InfoRow } from "../common/parts";
import { useStaffApi } from "../../lib/staffApi";
import { canReopenTicket, formatStaffError, ticketTimeline } from "../../lib/staffLogic";
import { dayMonth, vnTime } from "../../lib/vnTime";

/** TA3/TA7: tiến độ yêu cầu; bổ sung thông tin khi đang xử lý, mở lại trong 24 giờ. */
export function TicketDetail({ item, onChanged }: { item: StaffTicketItem; onChanged: (t: StaffTicketItem) => void }) {
  const { api, online, session } = useStaffApi();
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [images, setImages] = useState<LocalAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = item.status !== "RESOLVED";
  const reopenable = canReopenTicket(item);

  const submit = async () => {
    if (busy || !online) return;
    if (open && note.trim().length < 3) {
      setError("Nhập thông tin bổ sung (ít nhất 3 ký tự).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const updated = open
        ? await api.addStaffTicketNote(item.id, note.trim(), images.map((x) => x.base64))
        : await api.reopenStaffSupportTicket(item.id, note.trim() || undefined);
      images.forEach(discardLocalAttachment);
      setImages([]);
      onChanged(updated);
      setNote("");
      setWriting(false);
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={{ gap: 4 }}>
        <Txt weight="bold" size={18} color={colors.muc}>
          {item.description}
        </Txt>
        <AttachmentViewer
          attachments={item.attachments ?? []}
          loadBlob={(attId) => api.getStaffTicketAttachment(item.id, attId)}
        />
        {item.device_name ? <InfoRow label="Máy" value={item.device_name} /> : null}
        <InfoRow label="Gửi lúc" value={`${dayMonth(item.created_at)}, ${vnTime(item.created_at)}`} />
        {(item.messages ?? []).map((m) => (
          <View key={m.id} style={{ paddingTop: 8 }}>
            <Txt weight="semibold" size={14} color={colors.chuPhu}>
              {m.from_it ? "IT đơn vị" : !m.author_name || m.author_name === session?.full_name ? "Bạn" : m.author_name} · {dayMonth(m.created_at)}, {vnTime(m.created_at)}
            </Txt>
            <Txt size={16} color={colors.muc}>
              {m.body}
            </Txt>
            <AttachmentViewer
              attachments={m.attachments ?? []}
              loadBlob={(attId) => api.getStaffTicketAttachment(item.id, attId)}
            />
          </View>
        ))}
        <View style={{ paddingTop: 12 }}>
          {ticketTimeline(item).map((step, i, all) => (
            <View key={step.title} style={styles.step}>
              <View style={styles.rail}>
                <View style={[styles.dot, step.state === "done" && styles.dotDone, step.state === "current" && styles.dotCurrent]} />
                {i < all.length - 1 ? <View style={styles.line} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: 14 }}>
                <Txt weight="semibold" size={16} color={step.state === "todo" ? colors.chuPhu : colors.muc}>
                  {step.title}
                </Txt>
                {step.detail ? (
                  <Txt size={14} color={colors.chuPhu}>
                    {step.detail}
                  </Txt>
                ) : null}
              </View>
            </View>
          ))}
        </View>
        {writing ? (
          <TextInput
            label={open ? "Thông tin bổ sung" : "Lý do mở lại (tùy chọn)"}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={500}
          />
        ) : null}
        {writing && open ? <AttachmentPicker items={images} onChange={setImages} /> : null}
        {error ? <Alert tone="chan" title="Không gửi được" message={error} /> : null}
      </View>
      {open || reopenable ? (
        <Button
          variant="outline"
          label={writing ? (open ? "Gửi bổ sung" : "Xác nhận mở lại") : open ? "Trả lời, bổ sung thông tin" : "Mở lại yêu cầu (trong 24 giờ)"}
          loading={busy}
          disabled={!online || busy}
          onPress={() => (writing ? void submit() : setWriting(true))}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "space-between", gap: 20, padding: 18 },
  step: { flexDirection: "row", gap: 14 },
  rail: { alignItems: "center", width: 18 },
  dot: { width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: colors.duongKe },
  dotDone: { backgroundColor: colors.xanhXeBuyt, borderColor: colors.xanhXeBuyt },
  dotCurrent: { backgroundColor: colors.vangDong, borderColor: colors.xanhDongCo },
  line: { flex: 1, width: 3, backgroundColor: colors.duongKe },
});
