import React, { useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { PassengerTrip } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { Header, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { dayTimeLabel } from "../../logic/time";

const REASONS = ["Bị trừ hai lần", "Sai giá hoặc thiếu ưu đãi", "Đã xuống mà chưa được hoàn", "Không đi chuyến này", "Lý do khác"];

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
  const [trips, setTrips] = useState<PassengerTrip[]>([]);
  const [selected, setSelected] = useState<string[]>(scanId ? [scanId] : []);
  const [picking, setPicking] = useState(!scanId);
  const [reason, setReason] = useState(REASONS[0]);
  const [description, setDescription] = useState("");
  const [evidenceNote, setEvidenceNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [tripsError, setTripsError] = useState<string | null>(null);

  useEffect(() => {
    if (!session) return;
    api.listPassengerTrips({ limit: 20 }).then(
      (r) => setTrips(r.items),
      (e) => setTripsError(formatApiError(e).message),
    );
  }, [api, session]);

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
    setBusy(true);
    try {
      const fullDesc = evidenceNote.trim()
        ? `${description.trim()}\n[Mã tham chiếu: ${evidenceNote.trim()}]`
        : description.trim();
      await api.createPassengerComplaint({ reason, description: fullDesc, scan_ids: selected });
      Alert.alert("Đã gửi khiếu nại", "Bộ phận Trung tâm sẽ kiểm tra và phản hồi qua Thông báo.");
      router.back();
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
      header={<Header title="Báo trừ tiền sai" onBack={() => router.back()} />}
      top={
        chosen.length ? (
          <View style={styles.top}>
            {chosen.map((t) => (
              <Txt key={t.id} size={14} color={colors.trangNga}>
                {tripLine(t)}
              </Txt>
            ))}
          </View>
        ) : null
      }
      footer={<Button label="Gửi" loading={busy} onPress={() => void submit()} />}
    >
      <View style={styles.list}>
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
        {tripsError ? <Txt size={13} color={colors.tuChoi}>{tripsError}</Txt> : null}
        {picking ? (
          trips.map((t) => (
            <Choice key={t.id} role="checkbox" label={tripLine(t)} on={selected.includes(t.id)} onPress={() => toggle(t.id)} />
          ))
        ) : (
          <Button variant="soft" label="Thêm lượt khác cùng lý do" onPress={() => setPicking(true)} />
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
});
