import React, { useRef } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";

/** 6 ô mã OTP (V5, W2); gõ bằng bàn phím số của máy. */
export function OtpInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const input = useRef<TextInput>(null);
  return (
    <View style={{ gap: 8 }}>
      <Txt weight="medium" size={14} color={colors.chuPhu}>
        Mã OTP gửi tới số của khách
      </Txt>
      <Pressable
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel="Nhập mã OTP 6 chữ số"
        onPress={() => {
          input.current?.blur();
          input.current?.focus();
        }}
      >
        {Array.from({ length: 6 }, (_, i) => (
          <View key={i} style={[styles.box, i === Math.min(value.length, 5) && styles.boxActive]}>
            <Txt weight="number" size={30} color={colors.muc}>
              {value[i] ?? ""}
            </Txt>
          </View>
        ))}
      </Pressable>
      <TextInput
        ref={input}
        autoFocus
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        maxLength={6}
        caretHidden
        style={styles.hidden}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  box: {
    width: 64,
    height: 74,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.duongKe,
    alignItems: "center",
    justifyContent: "center",
  },
  boxActive: { borderColor: colors.xanhXeBuyt, borderWidth: 2 },
  hidden: { position: "absolute", width: 1, height: 1, opacity: 0 },
});
