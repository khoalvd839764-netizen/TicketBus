import React, { useCallback, useEffect, useState } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { FeedbackKind, RouteSummary, ServiceFeedback } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, TextInput, Txt } from "@ticketbus/ui-mobile";
import { RoutePicker } from "../../features/common/RoutePicker";
import { Header, MessageView, Segmented, SheetScreen } from "../../features/common/ui";
import { dayText, FEEDBACK_KINDS, occurredAt, timeText } from "../../logic/feedback";
import { dayTimeLabel } from "../../logic/time";
import { formatApiError, usePassengerApi } from "../../lib/api";

type Tab = "NEW" | "SENT";

function Choice({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      style={[styles.choice, on && styles.choiceOn]}
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
    >
      <View style={[styles.circle, on && styles.circleOn]} />
      <Txt weight="semibold" size={15} color={on ? colors.xanhXeBuyt : colors.muc} style={styles.flex}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Phản ánh dịch vụ: thái độ, bỏ trạm, để quên đồ. Trừ tiền sai đi theo màn "Báo trừ tiền sai". */
export default function FeedbackRoute() {
  const router = useRouter();
  const { routeId: fromRoute, at: fromTime } = useLocalSearchParams<{ routeId?: string; at?: string }>();
  const { api, session } = usePassengerApi();
  const [start] = useState(() => (fromTime ? new Date(fromTime) : new Date()));
  const [tab, setTab] = useState<Tab>("NEW");
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [routeId, setRouteId] = useState<string | null>(fromRoute ?? null);
  const [kind, setKind] = useState<FeedbackKind>("ATTITUDE");
  const [day, setDay] = useState(dayText(start));
  const [time, setTime] = useState(timeText(start));
  const [plate, setPlate] = useState("");
  const [description, setDescription] = useState("");
  const [items, setItems] = useState<ServiceFeedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!session) return;
    setError(null);
    Promise.all([api.listPublicRoutes(), api.listPassengerFeedback()]).then(
      ([r, f]) => {
        setRoutes(r.items);
        setItems(f.items);
      },
      (e) => setError(formatApiError(e).message),
    );
  }, [api, session]);

  useEffect(load, [load]);

  const submit = async () => {
    const happened = occurredAt(day, time);
    if (!routeId) return Alert.alert("Chưa chọn tuyến", "Chọn tuyến xe bạn muốn phản ánh.");
    if (!happened) return Alert.alert("Ngày giờ chưa đúng", "Nhập ngày dạng 24/12 và giờ dạng 07:30.");
    if (!description.trim()) return Alert.alert("Thiếu mô tả", "Vui lòng mô tả sự việc.");
    setBusy(true);
    try {
      await api.createPassengerFeedback({
        kind,
        route_id: routeId,
        occurred_at: happened.toISOString(),
        description: description.trim(),
        vehicle_plate: plate.trim() || undefined,
      });
      setDescription("");
      setPlate("");
      setTab("SENT");
      load();
      Alert.alert("Đã gửi phản ánh", "Đơn vị khai thác tuyến sẽ trả lời qua Thông báo.");
    } catch (e) {
      Alert.alert("Chưa gửi được", formatApiError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SheetScreen
      header={<Header title="Phản ánh dịch vụ" onBack={() => router.back()} />}
      footer={tab === "NEW" ? <Button label="Gửi phản ánh" loading={busy} onPress={() => void submit()} /> : null}
    >
      <View style={styles.content}>
        <Segmented
          options={[
            { value: "NEW", label: "Gửi mới" },
            { value: "SENT", label: "Đã gửi" },
          ]}
          value={tab}
          onChange={setTab}
        />
        {error ? (
          <>
            <Txt color={colors.tuChoi}>{error}</Txt>
            <Button label="Thử lại" variant="outline" onPress={load} />
          </>
        ) : null}
        {tab === "NEW" ? (
          <View style={styles.list}>
            {FEEDBACK_KINDS.map((k) => (
              <Choice key={k.value} label={k.label} on={kind === k.value} onPress={() => setKind(k.value)} />
            ))}
            <RoutePicker routes={routes} value={routeId} onChange={setRouteId} />
            <View style={styles.row}>
              <View style={styles.flex}>
                <TextInput label="Ngày" value={day} onChangeText={setDay} />
              </View>
              <View style={styles.flex}>
                <TextInput label="Giờ" value={time} onChangeText={setTime} />
              </View>
            </View>
            <TextInput label="Biển số xe (nếu nhớ)" value={plate} onChangeText={setPlate} autoCapitalize="characters" />
            <TextInput label="Mô tả sự việc" value={description} onChangeText={setDescription} multiline maxLength={1000} style={styles.area} />
          </View>
        ) : (
          <View style={styles.list}>
            {items && !items.length ? (
              <MessageView
                icon="doc"
                title="Chưa có phản ánh nào"
                message="Phản ánh dịch vụ bạn gửi và câu trả lời của đơn vị sẽ hiện ở đây."
              />
            ) : null}
            {(items ?? []).map((f) => (
              <View key={f.id} style={styles.card}>
                <Txt weight="bold" size={16}>
                  #{f.number} · {FEEDBACK_KINDS.find((k) => k.value === f.kind)?.label} · Tuyến {f.route.ref}
                </Txt>
                <Txt size={13} color={colors.chuPhu}>
                  {dayTimeLabel(f.occurred_at)}
                </Txt>
                <Txt size={15}>{f.description}</Txt>
                <Txt size={15} weight="semibold" color={f.reply ? colors.xanhXeBuyt : colors.chuPhu}>
                  {f.reply ? `${f.company_name}: ${f.reply}` : "Đang chờ trả lời"}
                </Txt>
              </View>
            ))}
          </View>
        )}
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 14 },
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
  row: { flexDirection: "row", gap: 10 },
  flex: { flex: 1 },
  area: { minHeight: 90, textAlignVertical: "top", paddingTop: 12 },
  card: { gap: 4, padding: 14, borderWidth: 1.5, borderColor: colors.duongKe, borderRadius: radii.input },
});
