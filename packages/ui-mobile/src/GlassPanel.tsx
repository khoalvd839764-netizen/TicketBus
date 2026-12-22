import React, { Fragment, useId, useState } from "react";
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { colors, glass, radii } from "@ticketbus/tokens";
import { squirclePath } from "./squircle";


export interface GlassPanelProps {
  children?: React.ReactNode;
  /** Hiện trống đồng chìm sau nội dung (màn chính). */
  drum?: boolean;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/** Mặt kính trước của xe: nền xanh đồng cổ, viền đồng chuyển màu, góc bo mượt như Figma. */
export function GlassPanel({ children, drum = false, radius = radii.glass, style }: GlassPanelProps) {
  const id = useId().replace(/:/g, "");
  const [size, setSize] = useState({ w: 0, h: 0 });
  const { w, h } = size;
  const half = glass.borderWidth / 2;
  const drumSize = Math.min(280, h - 16, w - 16);
  return (
    <View
      style={[styles.panel, style]}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {w > 0 ? (
        // Vẽ lại từ đầu khi đổi kích thước: Svg trên Android giữ khung cắt cũ sau khi xoay máy
        <Fragment key={`${w}x${h}`}>
          <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
            <Path d={squirclePath(w, h, radius, glass.smoothing)} fill={glass.bg} />
          </Svg>
          {drum ? (
            <Image
              source={require("../assets/trong-dong.png")}
              style={[
                styles.drum,
                { left: (w - drumSize) / 2, width: drumSize, height: drumSize, borderRadius: drumSize / 2 },
              ]}
              accessible={false}
            />
          ) : null}
          <Svg width={w} height={h} style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id={`shade${id}`} x1="0" y1={h * 0.35} x2="0" y2={h} gradientUnits="userSpaceOnUse">
                <Stop offset="0" stopColor={colors.xanhDongCo} stopOpacity="0" />
                <Stop offset="1" stopColor={colors.xanhDongCo} stopOpacity="0.96" />
              </LinearGradient>
              <LinearGradient id={`edge${id}`} x1="0.14" y1="0.14" x2="0.86" y2="0.86">
                <Stop offset="0" stopColor={glass.borderColors[0]} />
                <Stop offset="0.5" stopColor={glass.borderColors[1]} />
                <Stop offset="1" stopColor={glass.borderColors[2]} />
              </LinearGradient>
            </Defs>
            {drum ? <Path d={squirclePath(w, h, radius, glass.smoothing)} fill={`url(#shade${id})`} /> : null}
            <Path
              d={squirclePath(w - glass.borderWidth, h - glass.borderWidth, radius - half, glass.smoothing)}
              transform={`translate(${half} ${half})`}
              fill="none"
              stroke={`url(#edge${id})`}
              strokeWidth={glass.borderWidth}
            />
          </Svg>
        </Fragment>
      ) : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { padding: 28 },
  drum: { position: "absolute", top: 8, opacity: 0.8 },
});
