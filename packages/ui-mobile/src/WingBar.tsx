import React, { useId, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Defs, G, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { colors, glass } from "@ticketbus/tokens";
import type { BottomBarItem } from "./BottomBar";
import { Icon } from "./Icon";
import { Txt } from "./typography";

/** Chiều cao phần thân chứa tab và phần nút QR nhô lên phía trên vai cánh. */
export const WING_BAR_HEIGHT = 62;
export const WING_BAR_OVERHANG = 20;

const PILL_TOP = WING_BAR_OVERHANG + 15;
const PILL_HEIGHT = 47;
const PILL_INSET = 4;
const TAB_TOP = WING_BAR_OVERHANG + 13;
const TAB_HEIGHT = 49;
const QR_BUTTON_HEIGHT = WING_BAR_OVERHANG + WING_BAR_HEIGHT;

// Màu riêng của thanh cánh chim theo mẫu demo/thanh-canh-chim.html
const GLASS_TOP = "#0E6B49";
const GLASS_MID = "#083B29";
const GLOW_COLOR = "#2FBF87";
const QR_BOTTOM = "#C98F38";
const ACTIVE_PILL = "rgba(255,253,247,0.10)";

export interface WingHalf {
  edge: string;
  feather1: string;
  feather2: string;
}

export interface WingBarGeometry {
  height: number;
  glass: string;
  left: WingHalf;
  right: WingHalf;
  crest: string;
}

/** Hình học thanh cánh chim theo dp; y=0 là vai cánh, nửa phải soi gương nửa trái. */
export function wingBarGeometry(width: number, bottomInset: number): WingBarGeometry {
  const c = width / 2;
  const y = (v: number) => v + WING_BAR_OVERHANG;
  const height = WING_BAR_OVERHANG + WING_BAR_HEIGHT + bottomInset;

  const half = (s: -1 | 1): WingHalf => {
    const x = (dx: number) => c + s * dx;
    return {
      edge:
        `M ${c} ${y(39)} ` +
        `C ${x(4)} ${y(39)} ${x(7)} ${y(36.5)} ${x(11)} ${y(32)} ` +
        `L ${x(36)} ${y(9)} ` +
        `C ${x(42)} ${y(2)} ${x(50)} ${y(0)} ${x(61)} ${y(2)} ` +
        `C ${x(100)} ${y(8)} ${x(c - 40)} ${y(12)} ${x(c)} ${y(14)}`,
      feather1:
        `M ${x(35)} ${y(3)} ` +
        `C ${x(40)} ${y(-5)} ${x(48)} ${y(-8)} ${x(60)} ${y(-6)} ` +
        `C ${x(90)} ${y(-1)} ${x(116)} ${y(4)} ${x(144)} ${y(8)} ` +
        `C ${x(112)} ${y(6)} ${x(86)} ${y(2)} ${x(62)} ${y(-1)} ` +
        `C ${x(52)} ${y(-2)} ${x(45)} ${y(0)} ${x(39)} ${y(6)} Z`,
      feather2:
        `M ${x(36)} ${y(-6)} ` +
        `C ${x(41)} ${y(-13)} ${x(48)} ${y(-16)} ${x(58)} ${y(-14)} ` +
        `C ${x(76)} ${y(-11)} ${x(92)} ${y(-7)} ${x(108)} ${y(-2)} ` +
        `C ${x(90)} ${y(-4)} ${x(75)} ${y(-7)} ${x(59)} ${y(-9)} ` +
        `C ${x(50)} ${y(-10)} ${x(45)} ${y(-8)} ${x(39)} ${y(-3)} Z`,
    };
  };

  const left = half(-1);
  const right = half(1);
  const glassPath =
    `${right.edge} L ${width} ${height} L 0 ${height} L 0 ${y(14)} ` +
    `C 40 ${y(12)} ${c - 100} ${y(8)} ${c - 61} ${y(2)} ` +
    `C ${c - 50} ${y(0)} ${c - 42} ${y(2)} ${c - 36} ${y(9)} ` +
    `L ${c - 11} ${y(32)} C ${c - 7} ${y(36.5)} ${c - 4} ${y(39)} ${c} ${y(39)} Z`;
  const crest =
    `M ${c} ${y(-20)} ` +
    `C ${c + 21} ${y(-20)} ${c + 37} ${y(-12)} ${c + 28} ${y(4)} ` +
    `C ${c + 25} ${y(10)} ${c + 17} ${y(18)} ${c + 8} ${y(27)} ` +
    `C ${c + 4} ${y(31.5)} ${c - 4} ${y(31.5)} ${c - 8} ${y(27)} ` +
    `C ${c - 17} ${y(18)} ${c - 25} ${y(10)} ${c - 28} ${y(4)} ` +
    `C ${c - 37} ${y(-12)} ${c - 21} ${y(-20)} ${c} ${y(-20)} Z`;

  return { height, glass: glassPath, left, right, crest };
}

/** Thanh điều hướng cánh chim cho App Hành khách; kính chạy sát đáy màn, không dùng blur thời gian thực. */
export function WingBar({
  items,
  activeKey,
  onSelect,
  bottomInset = 0,
}: {
  items: BottomBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  /** Khoảng vùng vuốt / thanh điều hướng Android, lấy từ safe area. */
  bottomInset?: number;
}) {
  const id = useId().replace(/:/g, "");
  const { width: windowWidth } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState(0);
  const width = layoutWidth > 0 ? layoutWidth : windowWidth;
  const geo = wingBarGeometry(width, bottomInset);
  const colWidth = items.length > 0 ? width / items.length : 0;
  const activeIndex = items.findIndex((item) => item.key === activeKey);
  const showPill = width > 0 && activeIndex >= 0 && !items[activeIndex]?.raised;

  return (
    <View
      style={[styles.bar, { height: geo.height }]}
      pointerEvents="box-none"
      accessibilityRole="tablist"
      onLayout={(e) => {
        const next = e.nativeEvent.layout.width;
        setLayoutWidth((prev) => (prev === next ? prev : next));
      }}
    >
      {width > 0 ? (
        // Vẽ lại từ đầu khi đổi kích thước: Svg trên Android giữ khung cắt cũ sau khi xoay máy
        <Svg
          key={`${width}x${geo.height}`}
          width={width}
          height={geo.height}
          viewBox={`0 0 ${width} ${geo.height}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient id={`scrim${id}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.xanhDongCo} stopOpacity="0" />
              <Stop offset="0.3" stopColor={colors.xanhDongCo} stopOpacity="0.12" />
              <Stop offset="0.6" stopColor={colors.xanhDongCo} stopOpacity="0.6" />
              <Stop offset="1" stopColor={colors.xanhDongCo} stopOpacity="0.9" />
            </LinearGradient>
            <LinearGradient id={`glass${id}`} x1="0" y1={WING_BAR_OVERHANG} x2="0" y2={geo.height} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={GLASS_TOP} stopOpacity="0.9" />
              <Stop offset="0.45" stopColor={GLASS_MID} stopOpacity="0.95" />
              <Stop offset="1" stopColor={colors.xanhDongCo} stopOpacity="0.97" />
            </LinearGradient>
            <RadialGradient id={`glow${id}`} cx={width / 2} cy={WING_BAR_OVERHANG + 20} r={110} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={GLOW_COLOR} stopOpacity="0.22" />
              <Stop offset="1" stopColor={GLOW_COLOR} stopOpacity="0" />
            </RadialGradient>
            <LinearGradient id={`rim${id}`} x1="0" y1="0" x2={width} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={glass.borderColors[1]} stopOpacity="0.25" />
              <Stop offset="0.36" stopColor={glass.borderColors[0]} />
              <Stop offset="0.5" stopColor={colors.vangDong} />
              <Stop offset="0.64" stopColor={glass.borderColors[0]} />
              <Stop offset="1" stopColor={glass.borderColors[1]} stopOpacity="0.25" />
            </LinearGradient>
            <LinearGradient id={`feather${id}`} x1="0" y1="0" x2={width} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0.08" stopColor={colors.vangDong} stopOpacity="0.2" />
              <Stop offset="0.38" stopColor={glass.borderColors[0]} />
              <Stop offset="0.62" stopColor={glass.borderColors[0]} />
              <Stop offset="0.92" stopColor={colors.vangDong} stopOpacity="0.2" />
            </LinearGradient>
            <LinearGradient
              id={`qr${id}`}
              x1="0"
              y1={0}
              x2="0"
              y2={WING_BAR_OVERHANG + 36}
              gradientUnits="userSpaceOnUse"
            >
              <Stop offset="0" stopColor={glass.borderColors[0]} />
              <Stop offset="0.5" stopColor={colors.vangDong} />
              <Stop offset="1" stopColor={QR_BOTTOM} />
            </LinearGradient>
          </Defs>
          <Rect width={width} height={geo.height} fill={`url(#scrim${id})`} />
          <Path d={geo.glass} fill={`url(#glass${id})`} />
          <Path d={geo.glass} fill={`url(#glow${id})`} />
          <Path d={geo.left.edge} fill="none" stroke={`url(#rim${id})`} strokeWidth={1.6} />
          <Path d={geo.right.edge} fill="none" stroke={`url(#rim${id})`} strokeWidth={1.6} />
          <G transform="translate(0 3)" opacity={0.28}>
            <Path d={geo.left.edge} fill="none" stroke={colors.trangNga} strokeWidth={1} />
            <Path d={geo.right.edge} fill="none" stroke={colors.trangNga} strokeWidth={1} />
          </G>
          <Path d={geo.left.feather1} fill={`url(#feather${id})`} />
          <Path d={geo.left.feather2} fill={`url(#feather${id})`} opacity={0.75} />
          <Path d={geo.right.feather1} fill={`url(#feather${id})`} />
          <Path d={geo.right.feather2} fill={`url(#feather${id})`} opacity={0.75} />
          <Path d={geo.crest} fill={`url(#qr${id})`} />
        </Svg>
      ) : null}

      {showPill ? (
        <View
          pointerEvents="none"
          style={[
            styles.pill,
            {
              left: colWidth * activeIndex + PILL_INSET,
              width: Math.max(0, colWidth - PILL_INSET * 2),
            },
          ]}
        />
      ) : null}

      {width > 0
        ? items.map((item, i) => {
            const active = item.key === activeKey;
            const color = active ? colors.vangDong : colors.trangNga;
            const raised = !!item.raised;
            return (
              <Pressable
                key={item.key}
                onPress={() => onSelect(item.key)}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                style={[raised ? styles.qrTab : styles.tab, { left: colWidth * i, width: colWidth }]}
              >
                {({ pressed }) => (
                  <>
                    <View style={pressed ? styles.iconPressed : undefined}>
                      <Icon name={item.icon} size={raised ? 26 : 22} color={raised ? colors.muc : color} />
                    </View>
                    <Txt
                      weight={active ? "bold" : "medium"}
                      size={12}
                      color={color}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      maxFontSizeMultiplier={1.3}
                      style={styles.label}
                    >
                      {item.label}
                    </Txt>
                  </>
                )}
              </Pressable>
            );
          })
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { width: "100%" },
  pill: {
    position: "absolute",
    top: PILL_TOP,
    height: PILL_HEIGHT,
    borderRadius: 18,
    backgroundColor: ACTIVE_PILL,
  },
  // Dóng đáy để ở cỡ chữ 1.3 biểu tượng đẩy nhẹ lên thay vì nhãn tràn vào vùng vuốt
  tab: {
    position: "absolute",
    top: TAB_TOP,
    height: TAB_HEIGHT,
    alignItems: "center",
    justifyContent: "flex-end",
    paddingBottom: 3,
    gap: 2,
  },
  // Giữ nhãn dưới mũi chữ V (y=59) và trên vùng vuốt (y=82) cả ở cỡ chữ 1.3
  qrTab: {
    position: "absolute",
    top: 0,
    height: QR_BUTTON_HEIGHT,
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 5,
    paddingBottom: 1,
  },
  iconPressed: { transform: [{ scale: 0.9 }] },
  label: { alignSelf: "stretch", textAlign: "center", paddingHorizontal: 2 },
});
