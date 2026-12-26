import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt, type IconName } from "@ticketbus/ui-mobile";

/** Dòng nhãn - số của các màn tiền (U3, U4, W1, W4). */
export function Row({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.row}>
      <Txt weight={bold ? "bold" : "regular"} size={15} color={bold ? colors.muc : colors.chuPhu}>
        {label}
      </Txt>
      <Txt weight="number" size={18} color={colors.muc}>
        {value}
      </Txt>
    </View>
  );
}

export function Chip({
  label,
  active,
  disabled,
  onPress,
}: {
  label: string;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
      style={[styles.chip, active && styles.chipActive, disabled && { opacity: 0.5 }]}
      onPress={onPress}
    >
      <Txt weight="semibold" size={14} color={active ? colors.trangNga : colors.muc}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Thẻ chọn hai dòng (W3). */
export function ChoiceCard({
  title,
  sub,
  active,
  onPress,
}: {
  title: string;
  sub: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={[styles.choice, active && styles.choiceActive]}
      onPress={onPress}
    >
      <Txt weight="bold" size={16} color={colors.muc}>
        {title}
      </Txt>
      <Txt size={13} color={colors.chuPhu}>
        {sub}
      </Txt>
    </Pressable>
  );
}

export function TipRow({ icon, text }: { icon: IconName; text: string }) {
  return (
    <View style={styles.tip}>
      <Icon name={icon} size={20} color={colors.xanhXeBuyt} />
      <Txt size={15} color={colors.muc}>
        {text}
      </Txt>
    </View>
  );
}

/** Gạch đầu dòng trong ô nền tối (V5, W2). */
export function CheckLine({ text }: { text: string }) {
  return (
    <View style={styles.check}>
      <Icon name="check" size={16} color={colors.trangNga} />
      <Txt size={14} color={colors.trangNga} style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <View style={styles.stepper}>
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <React.Fragment key={label}>
            {i > 0 ? <View style={[styles.line, i <= current && { backgroundColor: colors.xanhXeBuyt }]} /> : null}
            <View style={[styles.dot, done && styles.dotDone, active && styles.dotActive]}>
              {done ? (
                <Icon name="check" size={14} color={colors.trangNga} />
              ) : (
                <Txt weight="semibold" size={13} color={active ? colors.trangNga : colors.chuPhu}>
                  {String(i + 1)}
                </Txt>
              )}
            </View>
            <Txt weight={active ? "semibold" : "regular"} size={14} color={active ? colors.muc : colors.chuPhu}>
              {label}
            </Txt>
          </React.Fragment>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  chip: {
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    backgroundColor: colors.trangNga,
    alignItems: "center",
  },
  chipActive: { backgroundColor: colors.xanhXeBuyt, borderColor: colors.xanhXeBuyt },
  choice: { flex: 1, gap: 2, padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: colors.duongKe },
  choiceActive: { borderColor: colors.xanhXeBuyt, backgroundColor: colors.khoiNen },
  tip: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderRadius: 16, backgroundColor: colors.khoiNen },
  check: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.khoiNen, alignItems: "center", justifyContent: "center" },
  dotDone: { backgroundColor: colors.xanhXeBuyt },
  dotActive: { backgroundColor: colors.xanhDongCo },
  line: { width: 40, height: 2, backgroundColor: colors.duongKe },
});
