import React from "react";
import { Alert as Dialog, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { IncidentKind } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "../features/common/layout";
import { usePosApi } from "../lib/api";
import { formatTime } from "../lib/format";
import type { SosState } from "../lib/sos";

const KINDS: Array<{ value: IncidentKind; label: string }> = [
  { value: "ASSAULT", label: "Hành hung, gây rối" },
  { value: "MEDICAL", label: "Cấp cứu y tế" },
  { value: "FIRE", label: "Cháy, khói" },
  { value: "ACCIDENT", label: "Tai nạn" },
  { value: "BREAKDOWN", label: "Xe hỏng" },
  { value: "OTHER", label: "Việc khác" },
];

const PHONES = [
  { number: "113", label: "Công an" },
  { number: "115", label: "Cấp cứu" },
  { number: "114", label: "Cứu hỏa" },
];

function status(sos: SosState): { title: string; note: string; bg: string } {
  const i = sos.incident;
  if (sos.phase === "rejected") return { title: "KHÔNG GỬI ĐƯỢC", note: `${sos.error} Hãy gọi điện.`, bg: colors.tuChoi };
  if (sos.phase === "unsent") return { title: "CHƯA GỬI ĐƯỢC", note: "Hãy gọi điện. Máy tự gửi lại khi có mạng.", bg: colors.tuChoi };
  if (!i) return { title: "Đang gửi…", note: "Chưa có xác nhận từ máy chủ.", bg: colors.matMang };
  if (i.status === "RESOLVED") return { title: "Quản lý đã đóng báo động", note: i.resolution_note ?? "", bg: colors.hopLe };
  if (i.status === "ACKNOWLEDGED") {
    return { title: "Quản lý đã nhận", note: `${i.acked_by_name ?? "Quản lý"}, lúc ${formatTime(i.acked_at!)}`, bg: colors.hopLe };
  }
  return { title: "Đã gửi, chờ quản lý nhận", note: "Nguy hiểm thì gọi ngay, đừng chờ.", bg: colors.matMang };
}

/** Màn SOS: trạng thái gửi, chọn loại, gọi khẩn cấp, báo bấm nhầm. */
export default function SosRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tablet } = useLayout();
  const { sos, chooseSos, clearSos } = usePosApi();

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));
  if (!sos) {
    return (
      <View style={[styles.screen, styles.empty]}>
        <Txt color={colors.trangNga}>Không có báo động đang mở.</Txt>
        <Button label="Quay lại" variant="onDark" onPress={leave} />
      </View>
    );
  }

  const view = status(sos);
  const closed = sos.phase === "rejected" || sos.incident?.status === "RESOLVED";
  const call = (number: string) =>
    Linking.openURL(`tel:${number}`).catch(() => Dialog.alert("Máy không gọi được", `Dùng điện thoại khác gọi ${number}.`));

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[
          styles.body,
          tablet && styles.bodyTablet,
          { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={[styles.status, { backgroundColor: view.bg }]} accessibilityLiveRegion="polite">
          <Txt weight="bold" size={26} color={colors.trangNga} align="center">
            {view.title}
          </Txt>
          <Txt size={15} color={colors.trangNga} align="center">
            {view.note}
          </Txt>
        </View>

        <View style={styles.row}>
          {PHONES.map((p) => (
            <Pressable key={p.number} style={styles.phone} onPress={() => void call(p.number)} accessibilityRole="button">
              <Txt weight="number" size={34} color={colors.tuChoi}>
                {p.number}
              </Txt>
              <Txt weight="semibold" size={14}>
                Gọi {p.label.toLowerCase()}
              </Txt>
            </Pressable>
          ))}
        </View>

        {closed ? null : (
          <>
            <Txt weight="semibold" color={colors.trangNga}>
              Chuyện gì đang xảy ra?
            </Txt>
            <View style={styles.grid}>
              {KINDS.map((k) => (
                <Pressable
                  key={k.value}
                  style={[styles.kind, sos.kind === k.value && styles.kindOn]}
                  onPress={() => void chooseSos({ kind: k.value })}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: sos.kind === k.value }}
                >
                  <Txt weight="semibold" size={16} align="center" color={sos.kind === k.value ? colors.muc : colors.trangNga}>
                    {k.label}
                  </Txt>
                </Pressable>
              ))}
            </View>
            {sos.falseAlarm ? (
              <Txt color={colors.vangDong} align="center">
                Đã báo là bấm nhầm, chờ quản lý xác nhận.
              </Txt>
            ) : (
              <Button label="Tôi bấm nhầm" variant="onDark" onPress={() => void chooseSos({ falseAlarm: true })} />
            )}
          </>
        )}

        <Button
          label={closed ? "Xong" : "Về màn soát vé"}
          variant="accent"
          onPress={() => {
            if (closed) clearSos();
            leave();
          }}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  empty: { alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  body: { paddingHorizontal: 16, gap: 14 },
  bodyTablet: { width: "100%", maxWidth: 720, alignSelf: "center" },
  status: { borderRadius: radii.button, padding: 20, gap: 6 },
  row: { flexDirection: "row", gap: 10 },
  phone: { flex: 1, minHeight: 92, borderRadius: radii.button, backgroundColor: colors.trangNga, alignItems: "center", justifyContent: "center" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 10 },
  kind: {
    width: "48.5%",
    minHeight: 60,
    borderRadius: radii.button,
    borderWidth: 1.5,
    borderColor: "rgba(255,253,247,0.4)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  kindOn: { backgroundColor: colors.vangDong, borderColor: colors.vangDong },
});
