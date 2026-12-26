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
}: {
  onKey: (key: string) => void;
  onPreset?: (amountStr: string) => void;
  showTripleZero?: boolean;
  disabled?: boolean;
}) {
  const rows = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [showTripleZero ? "000" : "", "0", "Xóa"],
  ];

  return (
    <View style={styles.pad}>
      {onPreset ? (
        <View style={styles.row}>
          {PRESETS.map(([label, val]) => (
            <Pressable
              key={label}
              disabled={disabled}
              style={({ pressed }) => [
                styles.presetKey,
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
        <View key={ri} style={styles.row}>
          {row.map((k, ci) =>
            k ? (
              <Pressable
                key={ci}
                disabled={disabled}
                style={({ pressed }) => [
                  styles.key,
                  pressed && styles.keyPressed,
                  disabled && styles.keyDisabled,
                ]}
                onPress={() => onKey(k)}
              >
                <Txt
                  weight="number"
                  size={k === "Xóa" || k === "000" ? 18 : 22}
                  color={colors.muc}
                >
                  {k}
                </Txt>
              </Pressable>
            ) : (
              <View key={ci} style={styles.keyEmpty} />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { gap: 10 },
  row: { flexDirection: "row", gap: 10 },
  key: {
    flex: 1,
    height: 62,
    borderRadius: 16,
    backgroundColor: colors.khoiNen,
    alignItems: "center",
    justifyContent: "center",
  },
  presetKey: {
    flex: 1,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.xanhXeBuyt,
    backgroundColor: colors.trangNga,
    alignItems: "center",
    justifyContent: "center",
  },
  keyPressed: { backgroundColor: colors.duongKe },
  keyDisabled: { opacity: 0.5 },
  keyEmpty: { flex: 1, height: 62 },
});
