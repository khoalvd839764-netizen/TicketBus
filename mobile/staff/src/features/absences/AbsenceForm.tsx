import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { StaffAbsencePreview, StaffAppAbsenceItem } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Alert, Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { useStaffApi } from "../../lib/staffApi";
import { ABSENCE_KIND_CHIPS, absenceNotice, formatStaffError, rangeError, withReference } from "../../lib/staffLogic";
import { vnDate } from "../../lib/vnTime";
import { AttachmentPicker, discardLocalAttachment, type LocalAttachment } from "../common/AttachmentPicker";
import { DateField } from "./DateField";

type AbsenceKind = keyof typeof ABSENCE_KIND_CHIPS;

/** T2/T5/T7/T10/T12: soạn đơn; ca bị ảnh hưởng, gấp hay bị chặn đều do server xét trước khi gửi. */
export function AbsenceForm({ onSent }: { onSent: (item: StaffAppAbsenceItem) => void }) {
  const { api, online } = useStaffApi();
  const today = vnDate();
  const [kind, setKind] = useState<AbsenceKind>("ANNUAL");
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState(today);
  const [reason, setReason] = useState("");
  const [images, setImages] = useState<LocalAttachment[]>([]);
  const [attachmentNote, setAttachmentNote] = useState("");
  const [preview, setPreview] = useState<StaffAbsencePreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const badRange = rangeError(fromDate, toDate);

  useEffect(() => {
    setPreview(null);
    setPreviewError(null);
    if (badRange || !online) return;
    let active = true;
    api
      .previewStaffAbsence({ from_date: fromDate, to_date: toDate, kind })
      .then((res) => {
        if (active) setPreview(res);
      })
      .catch((err) => {
        if (active) setPreviewError(formatStaffError(err));
      });
    return () => {
      active = false;
    };
  }, [api, badRange, fromDate, toDate, kind, online]);

  const notice = preview ? absenceNotice(preview) : null;
  const canSend = online && !busy && !badRange && !preview?.blocked_code;

  const send = async () => {
    if (!canSend) return;
    if (reason.trim().length < 3) {
      setError("Vui lòng nhập lý do (ít nhất 3 ký tự).");
      return;
    }
    const full = withReference(reason, "Mã giấy khám", kind === "SICK" ? attachmentNote : "", 500);
    if (full.over) {
      setError(`Lý do kèm mã giấy khám dài quá ${full.over} ký tự, hãy rút gọn.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const sent = await api.createStaffAbsence({
        from_date: fromDate,
        to_date: toDate,
        kind,
        reason: full.value,
        ...(images.length ? { images_base64: images.map((x) => x.base64) } : {}),
      });
      images.forEach(discardLocalAttachment);
      onSent(sent);
    } catch (err) {
      setError(formatStaffError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <View style={styles.top}>
        {!online ? <Alert tone="chan" title="Cần có mạng để gửi đơn xin nghỉ" /> : null}
        <Txt weight="medium" size={14} color={colors.chuPhu}>
          Loại nghỉ
        </Txt>
        <View style={styles.chipRow}>
          {(Object.keys(ABSENCE_KIND_CHIPS) as AbsenceKind[]).map((k) => (
            <Pressable
              key={k}
              style={[styles.chip, kind === k && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: kind === k }}
              onPress={() => setKind(k)}
            >
              <Txt weight="bold" size={17} color={kind === k ? colors.trangNga : colors.xanhXeBuyt}>
                {ABSENCE_KIND_CHIPS[k]}
              </Txt>
            </Pressable>
          ))}
        </View>
        <View style={styles.dates}>
          <DateField
            label="Từ ngày"
            value={fromDate}
            min={today}
            onChange={(v) => {
              setFromDate(v);
              if (v > toDate) setToDate(v);
            }}
          />
          <DateField label="Đến ngày" value={toDate} min={fromDate} onChange={setToDate} />
        </View>
        {badRange ? <Alert tone="chan" title={badRange} /> : null}
        {kind === "SICK" ? (
          <TextInput
            label="Mã giấy khám bệnh (tùy chọn)"
            placeholder="Mã in trên giấy khám"
            value={attachmentNote}
            onChangeText={setAttachmentNote}
          />
        ) : null}
        <AttachmentPicker items={images} onChange={setImages} />
        <TextInput label="Lý do" value={reason} onChangeText={setReason} multiline maxLength={500} />
        {previewError ? <Alert tone="chan" title="Chưa kiểm tra được ca" message={previewError} /> : null}
        {notice ? <Alert tone={notice.tone} title={notice.title} message={notice.message} /> : null}
        {error ? <Alert tone="chan" title="Không gửi được đơn" message={error} /> : null}
      </View>
      <Button
        label={preview?.urgent ? "Gửi đơn gấp" : "Gửi đơn"}
        loading={busy}
        disabled={!canSend}
        onPress={() => void send()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "space-between", gap: 20, padding: 18 },
  top: { gap: 12 },
  chipRow: { flexDirection: "row", gap: 8 },
  chip: {
    flex: 1,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.button,
    borderWidth: 1.5,
    borderColor: colors.xanhXeBuyt,
  },
  chipActive: { backgroundColor: colors.xanhXeBuyt },
  dates: { flexDirection: "row", gap: 10 },
});
