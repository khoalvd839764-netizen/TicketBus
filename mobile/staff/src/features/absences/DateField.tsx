import React, { useState } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { Pager } from "../common/parts";
import { addMonths, dayMonthYear, monthGrid, monthOf, monthTitle, WEEKDAY_SHORT } from "../../lib/vnTime";

/** Ô chọn ngày (T2): bấm mở lịch tháng, không phải gõ tay. */
export function DateField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: string;
  /** Ngày sớm nhất được chọn. */
  min: string;
  onChange: (iso: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(monthOf(value));

  return (
    <View style={styles.wrap}>
      <Txt weight="medium" size={14} color={colors.chuPhu}>
        {label}
      </Txt>
      <Pressable
        style={styles.field}
        accessibilityRole="button"
        accessibilityLabel={`${label} ${dayMonthYear(value)}`}
        onPress={() => {
          setMonth(monthOf(value));
          setOpen(true);
        }}
      >
        <Txt weight="medium" size={16} color={colors.muc}>
          {dayMonthYear(value)}
        </Txt>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Pager
              label={monthTitle(month)}
              onPrev={() => setMonth(addMonths(month, -1))}
              onNext={() => setMonth(addMonths(month, 1))}
            />
            <View style={styles.week}>
              {WEEKDAY_SHORT.map((d) => (
                <Txt key={d} size={12} color={colors.chuPhu} align="center" style={styles.cellText}>
                  {d}
                </Txt>
              ))}
            </View>
            {monthGrid(month).map((row, i) => (
              <View key={i} style={styles.week}>
                {row.map((day, j) => {
                  const disabled = !day || day < min;
                  const selected = day === value;
                  return (
                    <Pressable
                      key={day ?? `e${j}`}
                      style={[styles.cell, selected && styles.cellSelected]}
                      disabled={disabled}
                      accessibilityLabel={day ? dayMonthYear(day) : undefined}
                      onPress={() => {
                        if (!day) return;
                        onChange(day);
                        setOpen(false);
                      }}
                    >
                      <Txt
                        weight="number"
                        size={17}
                        color={selected ? colors.trangNga : disabled ? colors.duongKe : colors.muc}
                      >
                        {day ? Number(day.slice(8)) : ""}
                      </Txt>
                    </Pressable>
                  );
                })}
              </View>
            ))}
            <Button variant="outline" label="Đóng" onPress={() => setOpen(false)} />
          </View>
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
    borderRadius: radii.input,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
  },
  backdrop: { flex: 1, justifyContent: "center", padding: 18, backgroundColor: "rgba(6, 40, 28, 0.6)" },
  sheet: { gap: 6, padding: 16, borderRadius: 24, backgroundColor: colors.trangNga },
  week: { flexDirection: "row" },
  cellText: { flex: 1 },
  cell: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  cellSelected: { backgroundColor: colors.xanhXeBuyt },
});
