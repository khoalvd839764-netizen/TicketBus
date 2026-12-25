import React from "react";
import { Image, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";
import { colors, space } from "@ticketbus/tokens";
import { Button } from "./Button";
import { drumImage } from "./drumImage";
import { Icon, type IconName } from "./Icon";
import { Txt } from "./typography";

/** Tấm kính mờ sáng: chữ tối vẫn đọc rõ, nền trống đồng chỉ thoáng qua. */
export const FROSTED = "rgba(255,253,247,0.9)";

/**
 * Nền chung của app: xanh đậm, trống đồng hơi mờ và vài quầng sáng, các tấm kính nằm trên.
 * Không làm mờ theo thời gian thực: nền đứng yên nên ảnh chỉ làm mờ một lần lúc nạp.
 * `drum={false}` cho màn đã có trống đồng riêng, để không hiện hai trống.
 */
export const Backdrop = React.memo(function Backdrop({ drum = true }: { drum?: boolean }) {
  const { width } = useWindowDimensions();
  const size = Math.min(width * 1.1, 620);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {drum ? (
        <Image
          source={drumImage}
          blurRadius={2}
          style={[styles.drum, { width: size, height: size, borderRadius: size / 2 }]}
          accessible={false}
        />
      ) : null}
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="nen" x1="0" y1="0.375" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.xanhDongCo} stopOpacity="0" />
            <Stop offset="1" stopColor={colors.xanhDongCo} stopOpacity="0.55" />
          </LinearGradient>
          <RadialGradient id="vang" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={colors.vangDong} stopOpacity="0.32" />
            <Stop offset="1" stopColor={colors.vangDong} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="ngoc" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="#2FBF87" stopOpacity="0.36" />
            <Stop offset="1" stopColor="#2FBF87" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#nen)" />
        <Circle cx="6%" cy="24%" r="220" fill="url(#vang)" />
        <Circle cx="96%" cy="52%" r="280" fill="url(#ngoc)" />
        <Circle cx="20%" cy="86%" r="240" fill="url(#ngoc)" />
      </Svg>
    </View>
  );
});

/** Trạng thái rỗng hoặc lỗi. */
export function MessageView({
  icon = "clock",
  title,
  message,
  actionLabel,
  onAction,
  onDark,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  onDark?: boolean;
}) {
  return (
    <View style={styles.center}>
      <View style={styles.circle}>
        <Icon name={icon} size={28} color={colors.xanhXeBuyt} />
      </View>
      <Txt weight="semibold" size={17} color={onDark ? colors.trangNga : colors.muc} align="center">
        {title}
      </Txt>
      {message ? (
        <Txt size={14} color={onDark ? colors.trangNga : colors.chuPhu} align="center">
          {message}
        </Txt>
      ) : null}
      {actionLabel && onAction ? <Button label={actionLabel} variant={onDark ? "accent" : "outline"} onPress={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  drum: { position: "absolute", top: 40, alignSelf: "center", opacity: 0.6 },
  center: { alignItems: "center", justifyContent: "center", paddingVertical: 32, paddingHorizontal: space.lg, gap: space.md },
  circle: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.khoiNen, alignItems: "center", justifyContent: "center" },
});
