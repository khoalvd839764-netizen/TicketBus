import React, { useState } from "react";
import { StyleSheet, TextInput as RNTextInput, View, type TextInputProps } from "react-native";
import { colors, fontSizes, radii, space } from "@ticketbus/tokens";
import { Txt, fontFamily } from "./typography";

export interface TbTextInputProps extends TextInputProps {
  label?: string;
  error?: string;
}

export function TextInput({ label, error, style, onFocus, onBlur, ...rest }: TbTextInputProps) {
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.tuChoi : focused ? colors.xanhXeBuyt : colors.duongKe;
  return (
    <View style={styles.wrap}>
      {label ? (
        <Txt weight="medium" size={fontSizes.caption} color={colors.chuPhu}>
          {label}
        </Txt>
      ) : null}
      <RNTextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.chuPhu}
        cursorColor={colors.xanhXeBuyt}
        selectionColor={colors.vangDong}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        // Bù phần viền dày hơn để ô không nhảy khi bấm vào
        style={[
          styles.input,
          { borderColor, borderWidth: focused || error ? 2 : 1.5, paddingHorizontal: focused || error ? 16 : 16.5 },
          style,
        ]}
      />
      {error ? (
        <Txt weight="medium" size={fontSizes.label} color={colors.tuChoi} accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.xs + 2 },
  input: {
    minHeight: 54,
    borderRadius: radii.input,
    backgroundColor: "#FFFFFF",
    color: colors.muc,
    fontFamily: fontFamily.medium,
    fontSize: fontSizes.body,
    includeFontPadding: false,
  },
});
