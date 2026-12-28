import React, { useState } from "react";
import { Alert as Dialog, Pressable, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { ManualReason } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "../features/common/layout";
import { Sheet, Shell, useBack, useLock } from "../features/common/ui";
import { formatPosError, usePosApi } from "../lib/api";

/** E3, E4: lượt thủ công miễn vé. */
export default function ManualRoute() {
  const router = useRouter();
  const { wide } = useLayout();
  const { session, log, ref, submit, show } = usePosApi();
  const [reason, setReason] = useState<ManualReason | null>(null);
  const [selectedNote, setSelectedNote] = useState<string | undefined>(undefined);
  const [busy, run] = useLock();
  useBack(() => {
    if (!busy) router.back();
    return true;
  });

  if (!session) return null;
  if (!log?.trip) return <Redirect href="/" />;
  const infant = ref.data?.policy?.INFANT_MAX_AGE;
  const reasons: Array<[ManualReason, string, string?]> = [
    ["UNDER_AGE", infant ? `Trẻ dưới ${infant} tuổi` : "Trẻ nhỏ được miễn vé"],
    ["ELDERLY_VNEID", "Người cao tuổi, đã xem VNeID"],
    ["CCCD_UNREADABLE", "CCCD bị mờ, đã xem thẻ thật"],
    ["OTHER", "Người khuyết tật không có giấy tờ", "Người khuyết tật không có giấy tờ"],
    ["VEHICLE_TRANSFER", "Khách chuyển xe do sự cố"],
  ];
  const save = () => {
    const chosen = reason;
    if (!chosen) return;
    void run(async () => {
      try {
        show({
          outcome: await submit({
            method: "MANUAL_FREE",
            manual_reason: chosen,
            ...(selectedNote ? { note: selectedNote } : {}),
          }),
        });
        router.back();
      } catch (err) {
        Dialog.alert("Chưa ghi được lượt", formatPosError(err));
      }
    });
  };

  return (
    <Shell
      title="Lượt thủ công, miễn vé"
      footerOnSheet
      footer={
        <View style={styles.actions}>
          <Button variant="outline" label="Hủy" onPress={() => router.back()} style={styles.cancel} />
          <Button label="Ghi lượt 0đ" disabled={!reason} loading={busy} onPress={save} style={styles.save} />
        </View>
      }
    >
      <Sheet>
        <Txt size={15} color={colors.chuPhu}>
          Chọn lý do
        </Txt>
        <View style={[styles.list, wide && styles.grid]}>
          {reasons.map(([key, label, note]) => {
            const on = key === reason && (note ?? undefined) === selectedNote;
            return (
              <Pressable
                key={label}
                style={[styles.option, wide && styles.optionWide, on && styles.optionOn]}
                onPress={() => {
                  setReason(key);
                  setSelectedNote(note);
                }}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={[styles.radio, on && styles.radioOn]}>{on ? <View style={styles.radioDot} /> : null}</View>
                <Txt weight={on ? "semibold" : "medium"} style={styles.flex}>
                  {label}
                </Txt>
              </Pressable>
            );
          })}
        </View>
        {reason === "VEHICLE_TRANSFER" ? (
          <Txt size={14} color={colors.chuPhu}>
            Khách đã trả tiền ở xe cũ, không quét lại vé.
          </Txt>
        ) : null}
      </Sheet>
    </Shell>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { gap: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
  option: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 68, borderRadius: 20, borderWidth: 1.5, borderColor: colors.duongKe, paddingHorizontal: 18, paddingVertical: 10 },
  optionWide: { width: "48.8%" },
  optionOn: { borderColor: colors.xanhXeBuyt, borderWidth: 2, backgroundColor: colors.khoiNen },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.chuPhu, alignItems: "center", justifyContent: "center" },
  radioOn: { borderColor: colors.xanhXeBuyt, backgroundColor: colors.xanhXeBuyt },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.trangNga },
  actions: { flexDirection: "row", gap: 10 },
  cancel: { flex: 1 },
  save: { flex: 2 },
});
