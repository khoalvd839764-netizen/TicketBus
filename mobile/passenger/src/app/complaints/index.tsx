import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { CreateComplaintRequest, PassengerComplaint, PassengerTrip, RecordAttachment } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import {
  AttachmentPicker,
  AttachmentViewer,
  discardLocalAttachment,
  type LocalAttachment,
} from "../../features/common/Attachments";
import { Header, MessageView, Segmented, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { validateAttachments } from "../../logic/attachments";
import { dayTimeLabel } from "../../logic/time";

const REASONS = ["Bị trừ hai lần", "Sai giá hoặc thiếu ưu đãi", "Đã xuống mà chưa được hoàn", "Không đi chuyến này", "Lý do khác"];

const COMPLAINT_STATUS: Record<PassengerComplaint["status"], { label: string; tone: "cho" | "tot" | "xau" }> = {
  OPEN: { label: "Đang xử lý", tone: "cho" },
  WAITING_ADMIN: { label: "Chờ duyệt", tone: "cho" },
  ACCEPTED: { label: "Đã chấp nhận", tone: "tot" },
  REJECTED: { label: "Đã từ chối", tone: "xau" },
};

const tripLine = (t: PassengerTrip) =>
  `Tuyến ${t.route.ref}, ${dayTimeLabel(t.boarded_at)}${t.fare_charged === null ? "" : `, đã trả ${formatMoney(t.fare_charged)}`}`;

function Choice({ label, on, onPress, role }: { label: string; on: boolean; onPress: () => void; role: "radio" | "checkbox" }) {
  return (
    <Pressable
      style={[styles.choice, on && styles.choiceOn]}
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={{ checked: on }}
    >
      <View style={[styles.circle, on && styles.circleOn]} />
      <Txt weight="semibold" size={15} style={styles.flex}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** L3 · Báo trừ tiền sai (mở từ một chuyến, thêm được lượt khác cùng lý do). */
export default function ComplaintsRoute() {
  const router = useRouter();
  const { scanId } = useLocalSearchParams<{ scanId?: string }>();
  const { api, session } = usePassengerApi();
  const [tab, setTab] = useState<"new" | "track">(scanId ? "new" : "track");
  const [trips, setTrips] = useState<PassengerTrip[]>([]);
  const [complaints, setComplaints] = useState<PassengerComplaint[]>([]);
  const [complaintsLoading, setComplaintsLoading] = useState(false);
  const [complaintsError, setComplaintsError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>(scanId ? [scanId] : []);
  const [picking, setPicking] = useState(!scanId);
  const [reason, setReason] = useState(REASONS[0]);
  const [description, setDescription] = useState("");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [images, setImages] = useState<LocalAttachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [tripsError, setTripsError] = useState<string | null>(null);
  const userPickedTab = useRef(false);
  const didAutoSwitch = useRef(false);

  const loadComplaints = useCallback(() => {
    if (!session) return;
    setComplaintsLoading(true);
    setComplaintsError(null);
    api.listPassengerComplaints().then(
      (r) => {
        setComplaints(r.items);
        if (!scanId && !didAutoSwitch.current && !userPickedTab.current) {
          didAutoSwitch.current = true;
          if (r.items.length === 0) setTab("new");
        }
      },
      (e) => setComplaintsError(formatApiError(e).message),
    ).finally(() => setComplaintsLoading(false));
  }, [api, session, scanId]);

  useEffect(() => {
    if (!session) return;
    api.listPassengerTrips({ limit: 20 }).then(
      (r) => setTrips(r.items),
      (e) => setTripsError(formatApiError(e).message),
    );
    loadComplaints();
  }, [api, session, loadComplaints]);

  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    if (!selected.length) {
      Alert.alert("Chưa chọn lượt", "Chọn ít nhất một lượt cần kiểm tra.");
      return;
    }
    if (!description.trim()) {
      Alert.alert("Thiếu mô tả", "Vui lòng mô tả ngắn vấn đề.");
      return;
    }
    const imgErr = validateAttachments(images);
    if (imgErr) {
      Alert.alert("Ảnh minh chứng chưa hợp lệ", imgErr);
      return;
    }
    setBusy(true);
    try {
      const fullDesc = evidenceNote.trim()
        ? `${description.trim()}\n[Mã tham chiếu: ${evidenceNote.trim()}]`
        : description.trim();
      const body = {
        reason,
        description: fullDesc,
        scan_ids: selected,
        ...(images.length > 0 ? { images_base64: images.map((i) => i.base64) } : {}),
      } as CreateComplaintRequest;
      await api.createPassengerComplaint(body);
      Alert.alert("Đã gửi khiếu nại", "Bộ phận Trung tâm sẽ kiểm tra và phản hồi qua Thông báo.");
      images.forEach(discardLocalAttachment);
      setImages([]);
      setDescription("");
      setEvidenceNote("");
      setSelected([]);
      loadComplaints();
      setTab("track");
    } catch (e) {
      const status = (e as { problem?: { status?: number } }).problem?.status;
      Alert.alert(
        "Chưa gửi được khiếu nại",
        status === 404 || status === 405 || status === 501
          ? "Máy chủ chưa hỗ trợ gửi khiếu nại trên ứng dụng. Vui lòng liên hệ quầy vé hoặc Trung tâm."
          : formatApiError(e).message,
      );
    } finally {
      setBusy(false);
    }
  };

  const chosen = trips.filter((t) => selected.includes(t.id));

  return (
    <SheetScreen
      header={<Header title="Khiếu nại" onBack={() => router.back()} />}
      top={
        tab === "new" && chosen.length ? (
          <View style={styles.top}>
            {chosen.map((t) => (
              <Txt key={t.id} size={14} color={colors.trangNga}>
                {tripLine(t)}
              </Txt>
            ))}
          </View>
        ) : null
      }
      footer={tab === "new" ? <Button label="Gửi" loading={busy} onPress={() => void submit()} /> : undefined}
    >
      <View style={styles.list}>
        <Segmented
          options={[
            { value: "new", label: "Gửi mới" },
            { value: "track", label: `Theo dõi (${complaints.length})` },
          ]}
          value={tab}
          onChange={(t) => {
            userPickedTab.current = true;
            setTab(t);
          }}
        />
        {tab === "track" ? (
          <View style={styles.list}>
            {complaintsLoading && !complaints.length ? (
              <Txt size={14} color={colors.chuPhu}>Đang tải danh sách khiếu nại…</Txt>
            ) : null}
            {complaintsError ? (
              <View style={styles.list}>
                <Txt size={14} color={colors.tuChoi}>{complaintsError}</Txt>
                <Button label="Thử lại" variant="outline" onPress={loadComplaints} />
              </View>
            ) : null}
            {!complaintsLoading && !complaintsError && !complaints.length ? (
              <MessageView
                icon="doc"
                title="Chưa có khiếu nại nào"
                message="Các khiếu nại trừ tiền sai bạn gửi và tiến trình xử lý sẽ hiện ở đây."
              />
            ) : null}
            {complaints.map((c) => {
              const st = COMPLAINT_STATUS[c.status] ?? { label: c.status, tone: "cho" as const };
              const atts = (c as PassengerComplaint & { attachments?: RecordAttachment[] }).attachments ?? [];
              return (
                <View key={c.id} style={styles.trackCard}>
                  <View style={styles.trackHead}>
                    <Txt weight="bold" size={15} style={styles.flex}>
                      #{c.number} · {c.reason}
                    </Txt>
                    <StatusBadge tone={st.tone} label={st.label} />
                  </View>
                  <Txt size={13} color={colors.chuPhu}>{c.description}</Txt>
                  <AttachmentViewer
                    attachments={atts}
                    loadBlob={(attId) => api.getPassengerComplaintAttachment(c.id, attId)}
                  />
                  <Txt size={12} color={colors.chuPhu}>Gửi lúc {dayTimeLabel(c.created_at)}</Txt>
                  {c.reply ? (
                    <View style={styles.replyBox}>
                      <Txt weight="semibold" size={12} color={colors.xanhXeBuyt}>Phản hồi từ Trung tâm</Txt>
                      <Txt size={13}>{c.reply}</Txt>
                    </View>
                  ) : null}
                  {c.refund_amount !== null && c.refund_amount > 0 ? (
                    <Txt weight="semibold" size={13} color={colors.hopLe}>
                      Đã hoàn: {formatMoney(c.refund_amount)}
                    </Txt>
                  ) : null}
                  {c.closed_at ? (
                    <Txt size={12} color={colors.chuPhu}>Đóng lúc {dayTimeLabel(c.closed_at)}</Txt>
                  ) : null}
                </View>
              );
            })}
            {complaints.length ? (
              <Button label="Tải lại tiến trình" variant="outline" compact onPress={loadComplaints} />
            ) : null}
          </View>
        ) : (
          <>
            {REASONS.map((r) => (
              <Choice key={r} role="radio" label={r} on={reason === r} onPress={() => setReason(r)} />
            ))}
            <TextInput label="Mô tả thêm" value={description} onChangeText={setDescription} multiline style={styles.area} />
            <TextInput
              label="Mã giao dịch hoặc biên lai (tùy chọn)"
              placeholder="Ví dụ: mã giao dịch ngân hàng, số biên lai"
              value={evidenceNote}
              onChangeText={setEvidenceNote}
            />
            <AttachmentPicker items={images} onChange={setImages} />
            {tripsError ? <Txt size={13} color={colors.tuChoi}>{tripsError}</Txt> : null}
            {picking ? (
              trips.map((t) => (
                <Choice key={t.id} role="checkbox" label={tripLine(t)} on={selected.includes(t.id)} onPress={() => toggle(t.id)} />
              ))
            ) : (
              <Button variant="soft" label="Thêm lượt khác cùng lý do" onPress={() => setPicking(true)} />
            )}
          </>
        )}
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  top: { paddingHorizontal: 22, paddingBottom: 14 },
  list: { gap: 10 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 54,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    borderRadius: radii.input,
  },
  choiceOn: { borderWidth: 2, borderColor: colors.xanhXeBuyt, backgroundColor: colors.khoiNen },
  circle: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.chuPhu },
  circleOn: { borderWidth: 7, borderColor: colors.xanhXeBuyt },
  area: { minHeight: 76, textAlignVertical: "top", paddingTop: 12 },
  trackCard: {
    borderWidth: 1,
    borderColor: colors.duongKe,
    borderRadius: radii.input,
    padding: 12,
    gap: 6,
    backgroundColor: colors.trangNga,
  },
  trackHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  replyBox: { backgroundColor: colors.khoiNen, borderRadius: 10, padding: 10, gap: 4 },
});
