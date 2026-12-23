import React, { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { Stop } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";

/** Ô chọn trạm theo tên: chạm để mở danh sách trạm của chiều. */
export function StopPicker({
  label,
  stops,
  value,
  onChange,
}: {
  label: string;
  stops: Stop[];
  value: Stop | undefined;
  onChange: (seq: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.wrap}>
      <Txt weight="medium" size={14} color={colors.chuPhu}>
        {label}
      </Txt>
      <Pressable
        style={styles.field}
        onPress={() => setOpen(true)}
        disabled={!stops.length}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value?.name ?? "chưa chọn"}`}
      >
        <Txt weight="medium" numberOfLines={1}>
          {value?.name ?? "Chưa có trạm"}
        </Txt>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.dim} onPress={() => setOpen(false)} accessibilityLabel="Đóng" />
        <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
          <Txt weight="bold" size={18}>
            {label}
          </Txt>
          <ScrollView>
            {stops.map((s) => (
              <Pressable
                key={s.id}
                style={styles.item}
                onPress={() => {
                  onChange(s.seq);
                  setOpen(false);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: s.seq === value?.seq }}
              >
                <Txt weight={s.seq === value?.seq ? "bold" : "regular"} color={s.seq === value?.seq ? colors.xanhXeBuyt : colors.muc}>
                  {s.name}
                </Txt>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: 6 },
  field: {
    minHeight: 54,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    borderRadius: radii.input,
  },
  dim: { flex: 1, backgroundColor: "rgba(6,40,28,0.6)" },
  panel: {
    maxHeight: "70%",
    gap: 8,
    padding: 22,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
  },
  item: { minHeight: 46, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: colors.duongKe },
});
