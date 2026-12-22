import React from "react";
import { Text, type TextProps, type TextStyle } from "react-native";
import { useFonts } from "expo-font";
import { colors, fontSizes } from "@ticketbus/tokens";

// Android chọn file font theo tên họ, không theo fontWeight, nên mỗi độ đậm là một họ riêng.
export const fontFamily = {
  regular: "BeVietnamPro_400Regular",
  medium: "BeVietnamPro_500Medium",
  semibold: "BeVietnamPro_600SemiBold",
  bold: "BeVietnamPro_700Bold",
  number: "SairaSemiCondensed_700Bold",
} as const;

export type FontWeightName = keyof typeof fontFamily;

// Chiều cao tự nhiên của Saira. Android đẩy chữ lệch lên khi lineHeight thấp hơn mức này,
// nên giữ lineHeight tự nhiên và thu bằng lề âm để số luôn nằm giữa.
const NUMBER_NATURAL_LEADING = 1.574;

/** Gọi một lần ở layout gốc; trả false khi font chưa sẵn sàng. Font đóng gói trong app, không cần mạng. */
export function useTicketBusFonts(): boolean {
  const [loaded, error] = useFonts({
    [fontFamily.regular]: require("@expo-google-fonts/be-vietnam-pro/400Regular/BeVietnamPro_400Regular.ttf"),
    [fontFamily.medium]: require("@expo-google-fonts/be-vietnam-pro/500Medium/BeVietnamPro_500Medium.ttf"),
    [fontFamily.semibold]: require("@expo-google-fonts/be-vietnam-pro/600SemiBold/BeVietnamPro_600SemiBold.ttf"),
    [fontFamily.bold]: require("@expo-google-fonts/be-vietnam-pro/700Bold/BeVietnamPro_700Bold.ttf"),
    [fontFamily.number]: require("@expo-google-fonts/saira-semi-condensed/700Bold/SairaSemiCondensed_700Bold.ttf"),
  });
  if (error) throw error;
  return loaded;
}

export interface TxtProps extends TextProps {
  weight?: FontWeightName;
  size?: number;
  color?: string;
  align?: TextStyle["textAlign"];
  /** Hệ số chiều cao dòng. Mặc định 1,35 để không cắt dấu tiếng Việt. */
  leading?: number;
}

export function Txt({
  weight = "regular",
  size = fontSizes.body,
  color = colors.muc,
  align,
  leading = 1.35,
  style,
  ...rest
}: TxtProps) {
  const lineHeight = Math.round(size * (weight === "number" ? NUMBER_NATURAL_LEADING : leading));
  const trim = weight === "number" ? (size * leading - lineHeight) / 2 : 0;
  return (
    <Text
      {...rest}
      style={[
        {
          fontFamily: fontFamily[weight],
          fontSize: size,
          lineHeight,
          marginVertical: trim || undefined,
          color,
          textAlign: align,
          includeFontPadding: false,
        },
        style,
      ]}
    />
  );
}
