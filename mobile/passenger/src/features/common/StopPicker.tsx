import React from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { Stop } from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";
import { BottomPanel } from "./BottomPanel";

/** Ô chọn trạm theo tên: chạm để mở StopSheet. */
export function StopField({ label, value, disabled, onPress }: { label: string; value: Stop | undefined; disabled?: boolean; onPress: () => void }) {
  return (
    <View style={styles.wrap}>
      <Txt weight="medium" size={14} color={colors.chuPhu}>
        {label}
      </Txt>
      <Pressable
        style={styles.field}
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value?.name ?? "chưa chọn"}`}
      >
        <Txt weight="medium" numberOfLines={1}>
          {value?.name ?? "Chưa có trạm"}
        </Txt>
      </Pressable>
    </View>
  );
}

/** Danh sách trạm của chiều; đặt ngang hàng với SheetScreen. */
export function StopSheet({
  label,
  stops,
  value,
  onChange,
  onClose,
}: {
  label: string;
  stops: Stop[];
  value: Stop | undefined;
  onChange: (seq: number) => void;
  onClose: () => void;
}) {
  return (
    <BottomPanel onClose={onClose}>
      <Txt weight="bold" size={18}>
        {label}
      </Txt>
      <ScrollView style={styles.list}>
        {stops.map((s) => {
          const on = s.seq === value?.seq;
          return (
            <Pressable
              key={s.seq}
              style={styles.item}
              onPress={() => {
                onChange(s.seq);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
            >
              <Txt weight={on ? "bold" : "regular"} color={on ? colors.xanhXeBuyt : colors.muc}>
                {s.name}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
    </BottomPanel>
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
  list: { flexShrink: 1 },
  item: { minHeight: 46, justifyContent: "center", borderBottomWidth: 1, borderBottomColor: colors.duongKe },
});
