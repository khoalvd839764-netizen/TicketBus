import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import type { StaffAppAbsenceItem } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Alert, Button, Txt } from "@ticketbus/ui-mobile";
import { AttachmentViewer } from "../common/AttachmentViewer";
import { InfoRow, Note } from "../common/parts";
import { useStaffApi } from "../../lib/staffApi";
import { ABSENCE_KIND_LABELS, affectedSummary, canWithdrawAbsence, placeLabel } from "../../lib/staffLogic";
import { dayMonth, vnTime } from "../../lib/vnTime";

/** T3/T4/T8/T9: chi tiết đơn nghỉ. */
export function AbsenceDetail({
  item,
  busy,
  online,
  error,
  onWithdraw,
  onNew,
}: {
  item: StaffAppAbsenceItem;
  busy: boolean;
  online: boolean;
  error: string | null;
  onWithdraw: () => void;
  onNew: () => void;
}) {
  const { api } = useStaffApi();
  const shifts = item.affected_shifts;
  const stillMine = item.status === "REJECTED" || item.status === "EXPIRED";
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <View style={{ gap: 4 }}>
        <InfoRow label="Loại" value={ABSENCE_KIND_LABELS[item.kind]} />
        {item.from_date !== item.to_date ? (
          <InfoRow label="Đến ngày" value={dayMonth(item.to_date)} />
        ) : null}
        {item.reviewed_at ? (
          <InfoRow label="Trả lời lúc" value={`${dayMonth(item.reviewed_at)}, ${vnTime(item.reviewed_at)}`} />
        ) : (
          <InfoRow label="Gửi lúc" value={`${dayMonth(item.created_at)}, ${vnTime(item.created_at)}`} />
        )}
        {item.urgent ? <InfoRow label="Mức độ" value="Gấp" /> : null}
        {item.status === "PENDING" && shifts.length > 0 ? (
          <InfoRow
            label="Ca ảnh hưởng"
            value={
              shifts.length === 1 ? `${vnTime(shifts[0].start_at)}, ${placeLabel(shifts[0])}` : affectedSummary(shifts)
            }
          />
        ) : null}
        <View style={styles.reason}>
          <Txt size={14} color={colors.chuPhu}>
            {item.status === "REJECTED" ? "Lý do" : "Lý do bạn gửi"}
          </Txt>
          <Txt weight="medium" size={17} color={colors.muc}>
            {item.status === "REJECTED" ? item.reject_reason : item.reason}
          </Txt>
          <AttachmentViewer
            attachments={item.attachments ?? []}
            loadBlob={(attId) => api.getStaffAbsenceAttachment(item.id, attId)}
          />
        </View>
        {item.status === "PENDING" ? <Note text="Chưa được duyệt thì bạn vẫn phải đi làm ca này." /> : null}
        {item.status === "EXPIRED" ? <Note text="Đơn hết hạn vì đến giờ ca mà chưa được trả lời. Ca vẫn là của bạn." /> : null}
        {stillMine && shifts.length > 0 ? <Alert title={`Ca vẫn là của bạn: ${affectedSummary(shifts)}`} /> : null}
        {item.status === "APPROVED" ? (
          <Note text="Đơn đã duyệt không rút được trên app. Cần đổi thì liên hệ Quản lý đơn vị." />
        ) : null}
        {error ? <Alert tone="chan" title="Không rút được đơn" message={error} /> : null}
      </View>
      {canWithdrawAbsence(item.status) ? (
        <Button variant="outline" label="Rút đơn" loading={busy} disabled={!online || busy} onPress={onWithdraw} />
      ) : item.status === "REJECTED" || item.status === "EXPIRED" ? (
        <Button label="Tạo đơn ngày khác" disabled={!online} onPress={onNew} />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: "space-between", gap: 20, padding: 18 },
  reason: { gap: 4, paddingVertical: 12 },
});
