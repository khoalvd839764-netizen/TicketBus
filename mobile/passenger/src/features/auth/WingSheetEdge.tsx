import React, { useId, useState } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { glass } from "@ticketbus/tokens";

/** Nền tấm nhập đặc hơn kính mờ để chữ và ô nhập rõ trên nền xanh. */
export const WING_SHEET_BG = "#F6F7EF";

// Cùng đường cong `mep` trong demo/mo-app-dang-nhap.html, phóng 1,35 lần
const K = 1.35;
const EDGE_Y = (v: number) => 8 + v * K;
const SHOULDER_DX = 61 * K; // 82.35dp từ tâm màn hình
// Vẽ dư nền mỗi bên 2dp để màn bề rộng lẻ không bị hở vệt 1px ở mép
const BLEED = 2;

/** Chiều cao phần mép cánh có chữ V phía trên thân tấm nhập. */
export const WING_SHEET_EDGE_HEIGHT = Math.ceil(EDGE_Y(39) + 2);

function edgePaths(width: number): { fill: string; left: string; right: string } {
  const c = width / 2;
  const h = WING_SHEET_EDGE_HEIGHT;
  // Giữ dáng cánh như mẫu 360dp; máy rộng hơn thì kéo dài đoạn cánh ngoài ra hai mép
  const outerCp1Dx = Math.min(c - 40, 90 * K);
  const outerCp2Dx = Math.max(Math.min(c, 150), c - 30);

  const half = (s: -1 | 1): string => {
    const x = (d: number) => c + s * d * K;
    return (
      `M ${c} ${EDGE_Y(39)} ` +
      `C ${x(4)} ${EDGE_Y(39)} ${x(7)} ${EDGE_Y(36.5)} ${x(11)} ${EDGE_Y(32)} ` +
      `L ${x(36)} ${EDGE_Y(9)} ` +
      `C ${x(42)} ${EDGE_Y(2)} ${x(50)} ${EDGE_Y(0)} ${x(61)} ${EDGE_Y(2)} ` +
      `C ${c + s * outerCp1Dx} ${EDGE_Y(7)} ${c + s * outerCp2Dx} ${EDGE_Y(15)} ${c + s * c} ${EDGE_Y(20)}`
    );
  };

  const left = half(-1);
  const right = half(1);
  const fill =
    `${right} ` +
    `L ${width + BLEED} ${EDGE_Y(20)} L ${width + BLEED} ${h} L ${-BLEED} ${h} L ${-BLEED} ${EDGE_Y(20)} L 0 ${EDGE_Y(20)} ` +
    `C ${c - outerCp2Dx} ${EDGE_Y(15)} ${c - outerCp1Dx} ${EDGE_Y(7)} ${c - SHOULDER_DX} ${EDGE_Y(2)} ` +
    `C ${c - 50 * K} ${EDGE_Y(0)} ${c - 42 * K} ${EDGE_Y(2)} ${c - 36 * K} ${EDGE_Y(9)} ` +
    `L ${c - 11 * K} ${EDGE_Y(32)} ` +
    `C ${c - 7 * K} ${EDGE_Y(36.5)} ${c - 4 * K} ${EDGE_Y(39)} ${c} ${EDGE_Y(39)} Z`;

  return { fill, left, right };
}

/** Mép trên hình cánh chim có chữ V và viền đồng cho tấm nhập màn đăng nhập. */
export function WingSheetEdge() {
  const id = useId().replace(/:/g, "");
  const gradId = `sheetRim${id}`;
  const { width: windowWidth } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState(0);
  const width = layoutWidth > 0 ? layoutWidth : windowWidth;
  const paths = edgePaths(width);

  return (
    <View
      style={styles.wrap}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => {
        const next = e.nativeEvent.layout.width;
        setLayoutWidth((prev) => (prev === next ? prev : next));
      }}
    >
      {width > 0 ? (
        <Svg
          key={`${width}x${WING_SHEET_EDGE_HEIGHT}`}
          style={styles.svg}
          width={width + BLEED * 2}
          height={WING_SHEET_EDGE_HEIGHT}
          viewBox={`${-BLEED} 0 ${width + BLEED * 2} ${WING_SHEET_EDGE_HEIGHT}`}
        >
          <Defs>
            <LinearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={width} y2="0">
              <Stop offset="0" stopColor={glass.borderColors[1]} />
              <Stop offset="0.25" stopColor={glass.borderColors[0]} />
              <Stop offset="0.75" stopColor={glass.borderColors[0]} />
              <Stop offset="1" stopColor={glass.borderColors[1]} />
            </LinearGradient>
          </Defs>
          <Path d={paths.fill} fill={WING_SHEET_BG} />
          <Path d={paths.left} fill="none" stroke={`url(#${gradId})`} strokeWidth={2.2} />
          <Path d={paths.right} fill="none" stroke={`url(#${gradId})`} strokeWidth={2.2} />
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // Chồng 1px xuống thân tấm để không hở khe mảnh trên màn DPI lẻ
  wrap: { width: "100%", height: WING_SHEET_EDGE_HEIGHT, marginBottom: -1 },
  svg: { position: "absolute", left: -BLEED, top: 0 },
});
