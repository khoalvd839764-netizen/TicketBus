import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";

const PRESETS: Array<[string, string]> = [
  ["50k", "50000"],
  ["100k", "100000"],
  ["200k", "200000"],
  ["500k", "500000"],
];

export function NumPad({
  onKey,
  onPreset,
  showTripleZero = true,
  disabled = false,
  expand = false,
}: {
  onKey: (key: string) => void;
  onPreset?: (amountStr: string) => void;
  showTripleZero?: boolean;
  disabled?: boolean;
  /** Mở rộng chiều cao phím để lấp đầy không gian dọc (màn Mở ca). */
  expand?: boolean;
}) {
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [showTripleZero ? "000" : "", "0", "Xóa"],
  ];

  return (
    <View style={[styles.pad, expand && styles.padExpand]}>
      {onPreset ? (
        <View style={styles.row}>
          {PRESETS.map(([label, val]) => (
            <Pressable
              key={label}
              disabled={disabled}
              style={({ pressed }) => [
                styles.presetKey,
                expand && styles.presetKeyTall,
                pressed && styles.keyPressed,
                disabled && styles.keyDisabled,
              ]}
              onPress={() => onPreset(val)}
            >
              <Txt weight="semibold" size={14} color={colors.xanhXeBuyt}>
                {label}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}
      {rows.map((row, ri) => (
        <View key={ri} style={[styles.row, expand && styles.rowExpand]}>
          {row.map((k, ci) =>
            k ? (
              <Pressable
                key={ci}
                disabled={disabled}
                style={({ pressed }) => [
                  styles.key,
                  expand && styles.keyTall,
                  pressed && styles.keyPressed,
                  disabled && styles.keyDisabled,
                ]}
                onPress={() => onKey(k)}
              >
                <Txt
                  weight="number"
                  size={k === "Xóa" || k === "000" ? (expand ? 20 : 18) : expand ? 26 : 22}
                  color={colors.muc}
                >
                  {k}
                </Txt>
              </Pressable>
            ) : (
              <View key={ci} style={[styles.keyEmpty, expand && styles.keyTall]} />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { gap: 10 },
  padExpand: { flex: 1 },
  row: { flexDirection: "row", gap: 10 },
  rowExpand: { flex: 1 },
  key: {
    flex: 1,
    height: 62,
    borderRadius: 16,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
  },
  keyTall: {
    height: undefined,
    minHeight: 72,
  },
  presetKey: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.xanhXeBuyt,
    backgroundColor: colors.trangNga,
    alignItems: "center",
    justifyContent: "center",
  },
  presetKeyTall: {
    height: 48,
  },
  keyPressed: { backgroundColor: colors.duongKe },
  keyDisabled: { opacity: 0.5 },
  keyEmpty: { flex: 1, height: 62 },
});
