import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";

export function NumPad({
  onKey,
  showTripleZero = true,
  disabled = false,
}: {
  onKey: (key: string) => void;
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
  keyPressed: { backgroundColor: colors.duongKe },
  keyDisabled: { opacity: 0.5 },
  keyEmpty: { flex: 1, height: 62 },
});
