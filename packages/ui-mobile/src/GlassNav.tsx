import React, { useEffect, useId, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, { ClipPath, Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from "react-native-svg";
import { colors, glass } from "@ticketbus/tokens";
import type { BottomBarItem } from "./BottomBar";
import { Icon, type IconName } from "./Icon";
import { useReduceMotion } from "./motion";
import { Txt } from "./typography";

/** Chiều cao phần thân chứa mục tab và phần vòm cong phía trên (không gồm safe area inset). */
export const GLASS_TAB_HEIGHT = 60;
const GLASS_TAB_ARCH = 12;
const GLASS_TAB_SCRIM = 30;
export const GLASS_TAB_GAP = GLASS_TAB_ARCH;
export const GLASS_TAB_SPACE = GLASS_TAB_HEIGHT + GLASS_TAB_ARCH;

const DARK_TOP = "#0E6B49";
const DARK_MID = "#083B29";
const GLOW_COLOR = "#2FBF87";
const TAB_RADIUS = 24;
const TAB_ROW_PADDING = 6;
const TAB_PILL_INSET = 4;
const TAB_MAX_WIDTH = 640;
const TAB_SLIDE_MS = 240;
const SLIDE_MS = 220;
const SLIDE_EASE = Easing.out(Easing.cubic);

/** Nhớ vị trí dọc cuối cùng của miếng kính thanh bên khi chuyển giữa các màn App Quầy. */
let lastSidePillY: number | null = null;

/** Kích thước lần trước theo tên, để màn mới vẽ kính ngay từ khung hình đầu, không chờ đo lại. */
const sizeMemo = new Map<string, { width: number; height: number }>();

export interface GlassSurfaceProps {
  /** Đặt khi mỗi màn vẽ lại cùng một tấm kính (thanh bên). */
  memoKey?: string;
  tone?: "dark" | "light";
  radius?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

/**
 * Tấm kính tráng gương vẽ bằng SVG + lớp trong suốt (không dùng blur thời gian thực).
 * Tự đo kích thước qua onLayout và vẽ lại SVG khi đổi kích thước.
 */
export function GlassSurface({ memoKey, tone = "dark", radius = TAB_RADIUS, style, children }: GlassSurfaceProps) {
  const rawId = useId().replace(/:/g, "");
  const [size, setSize] = useState(() => (memoKey ? sizeMemo.get(memoKey) : undefined) ?? { width: 0, height: 0 });
  const isDark = tone === "dark";

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (memoKey) sizeMemo.set(memoKey, { width, height });
    setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
  };

  const { width, height } = size;
  const strokeW = 1.25;
  const inset = strokeW / 2;
  const innerR = Math.max(0, radius - inset);

  // Vệt phản chiếu bóng cong chéo ở nửa trên tấm kính
  const sheenPath =
    width > 0 && height > 0
      ? `M 0 0 L ${width} 0 L ${width} ${height * 0.34} Q ${width * 0.5} ${height * 0.58} 0 ${height * 0.42} Z`
      : "";

  return (
    <View
      onLayout={onLayout}
      style={[
        styles.surface,
        isDark ? styles.surfaceShadowDark : styles.surfaceShadowLight,
        { borderRadius: radius },
        style,
      ]}
    >
      {width > 0 && height > 0 ? (
        // Vẽ lại từ đầu khi đổi kích thước để Android không giữ khung cắt cũ sau khi xoay máy
        <Svg
          key={`${width}x${height}`}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <ClipPath id={`clip${rawId}`}>
              <Rect x={0} y={0} width={width} height={height} rx={radius} ry={radius} />
            </ClipPath>
            <LinearGradient id={`bg${rawId}`} x1="0" y1="0" x2="0" y2="1">
              {(isDark
                ? [
                    ["0", DARK_TOP, "0.9"],
                    ["0.48", DARK_MID, "0.95"],
                    ["1", colors.xanhDongCo, "0.97"],
                  ]
                : [
                    ["0", colors.trangNga, "0.96"],
                    ["1", colors.khoiNen, "0.92"],
                  ]
              ).map(([offset, color, opacity]) => (
                <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
              ))}
            </LinearGradient>
            <LinearGradient id={`sheen${rawId}`} x1="0" y1="0" x2="0.15" y2="1">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={isDark ? "0.16" : "0.42"} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </LinearGradient>
            <LinearGradient id={`border${rawId}`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={glass.borderColors[0]} stopOpacity={isDark ? "0.9" : "0.75"} />
              <Stop offset="0.42" stopColor={glass.borderColors[1]} stopOpacity={isDark ? "0.45" : "0.35"} />
              <Stop offset="1" stopColor={glass.borderColors[2]} stopOpacity={isDark ? "0.14" : "0.12"} />
            </LinearGradient>
            <LinearGradient id={`edge${rawId}`} x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
              <Stop offset="0.2" stopColor="#FFFFFF" stopOpacity={isDark ? "0.45" : "0.7"} />
              <Stop offset="0.8" stopColor="#FFFFFF" stopOpacity={isDark ? "0.45" : "0.7"} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </LinearGradient>
          </Defs>

          <Rect x={0} y={0} width={width} height={height} rx={radius} ry={radius} fill={`url(#bg${rawId})`} />
          <Path d={sheenPath} fill={`url(#sheen${rawId})`} clipPath={`url(#clip${rawId})`} />
          <Rect
            x={Math.min(radius * 0.6, width * 0.15)}
            y={1}
            width={Math.max(0, width - Math.min(radius * 1.2, width * 0.3))}
            height={1}
            fill={`url(#edge${rawId})`}
          />
          <Rect
            x={inset}
            y={inset}
            width={Math.max(0, width - strokeW)}
            height={Math.max(0, height - strokeW)}
            rx={innerR}
            ry={innerR}
            fill="none"
            stroke={`url(#border${rawId})`}
            strokeWidth={strokeW}
          />
        </Svg>
      ) : null}
      {children}
    </View>
  );
}

export interface GlassTabBarProps {
  items: BottomBarItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  bottomInset?: number;
  tone?: "dark" | "light";
}

/** Thanh điều hướng đáy dạng kính cong liền, chạy hết bề ngang và dính sát đáy màn hình. */
export function GlassTabBar({
  items,
  activeKey,
  onSelect,
  bottomInset = 0,
  tone = "dark",
}: GlassTabBarProps) {
  const id = useId().replace(/:/g, "");
  const isDark = tone === "dark";
  const reduce = useReduceMotion();
  const { width: windowWidth } = useWindowDimensions();
  const [layoutWidth, setLayoutWidth] = useState(0);
  const [rowWidth, setRowWidth] = useState(0);
  const width = layoutWidth > 0 ? layoutWidth : windowWidth;

  const peakY = GLASS_TAB_SCRIM;
  const edgeY = GLASS_TAB_SCRIM + GLASS_TAB_ARCH;
  const totalHeight = edgeY + GLASS_TAB_HEIGHT + bottomInset;
  const centerX = width / 2;
  // Parabol mượt đi qua đỉnh (centerX, peakY) và thoải xuống hai mép (0 / width, edgeY)
  const ctrlY = 2 * peakY - edgeY;
  const topCurve = `M 0 ${edgeY} Q ${centerX} ${ctrlY} ${width} ${edgeY}`;
  const glassPath = `${topCurve} L ${width} ${totalHeight} L 0 ${totalHeight} Z`;

  const innerWidth = Math.max(0, rowWidth - TAB_ROW_PADDING * 2);
  const colWidth = items.length > 0 ? innerWidth / items.length : 0;
  const activeIndex = items.findIndex((it) => it.key === activeKey);

  const slideX = useRef(new Animated.Value(0)).current;
  const mountedRef = useRef(false);

  useEffect(() => {
    if (activeIndex < 0 || colWidth <= 0) return;
    const target = activeIndex * colWidth;
    if (!mountedRef.current || reduce === true) {
      mountedRef.current = true;
      slideX.stopAnimation();
      slideX.setValue(target);
      return;
    }
    const anim = Animated.timing(slideX, {
      toValue: target,
      duration: TAB_SLIDE_MS,
      easing: SLIDE_EASE,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [activeIndex, colWidth, reduce, slideX]);

  const activeColor = isDark ? colors.vangDong : colors.xanhXeBuyt;
  const inactiveColor = isDark ? colors.trangNga : colors.muc;
  const scrimColor = isDark ? colors.xanhDongCo : colors.khoiNen;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.tabBarWrap, { height: totalHeight }]}
      onLayout={(e) => {
        const next = e.nativeEvent.layout.width;
        setLayoutWidth((prev) => (prev === next ? prev : next));
      }}
    >
      {width > 0 ? (
        <Svg
          key={`${width}x${totalHeight}-${tone}`}
          width={width}
          height={totalHeight}
          viewBox={`0 0 ${width} ${totalHeight}`}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        >
          <Defs>
            <LinearGradient id={`scrim${id}`} x1="0" y1="0" x2="0" y2={edgeY} gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={scrimColor} stopOpacity="0" />
              <Stop offset="0.5" stopColor={scrimColor} stopOpacity="0.2" />
              <Stop offset="1" stopColor={scrimColor} stopOpacity="0.55" />
            </LinearGradient>
            <LinearGradient
              id={`glass${id}`}
              x1="0"
              y1={peakY}
              x2="0"
              y2={totalHeight}
              gradientUnits="userSpaceOnUse"
            >
              {(isDark
                ? [
                    ["0", DARK_TOP, "0.7"],
                    ["0.34", DARK_MID, "0.89"],
                    ["1", colors.xanhDongCo, "0.96"],
                  ]
                : [
                    ["0", colors.trangNga, "0.76"],
                    ["0.34", colors.trangNga, "0.92"],
                    ["1", colors.khoiNen, "0.96"],
                  ]
              ).map(([offset, color, opacity]) => (
                <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
              ))}
            </LinearGradient>
            {isDark ? (
              <RadialGradient
                id={`glow${id}`}
                cx={centerX}
                cy={peakY + 18}
                r={Math.min(width * 0.45, 220)}
                gradientUnits="userSpaceOnUse"
              >
                <Stop offset="0" stopColor={GLOW_COLOR} stopOpacity="0.16" />
                <Stop offset="1" stopColor={GLOW_COLOR} stopOpacity="0" />
              </RadialGradient>
            ) : null}
            <LinearGradient id={`rim${id}`} x1="0" y1="0" x2={width} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor={glass.borderColors[1]} stopOpacity={isDark ? "0.15" : "0.12"} />
              <Stop offset="0.3" stopColor={glass.borderColors[0]} stopOpacity={isDark ? "0.72" : "0.52"} />
              <Stop offset="0.5" stopColor={colors.vangDong} stopOpacity={isDark ? "0.95" : "0.78"} />
              <Stop offset="0.7" stopColor={glass.borderColors[0]} stopOpacity={isDark ? "0.72" : "0.52"} />
              <Stop offset="1" stopColor={glass.borderColors[1]} stopOpacity={isDark ? "0.15" : "0.12"} />
            </LinearGradient>
            <LinearGradient id={`shine${id}`} x1="0" y1="0" x2={width} y2="0" gradientUnits="userSpaceOnUse">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
              <Stop offset="0.22" stopColor="#FFFFFF" stopOpacity={isDark ? "0.24" : "0.5"} />
              <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={isDark ? "0.34" : "0.7"} />
              <Stop offset="0.78" stopColor="#FFFFFF" stopOpacity={isDark ? "0.24" : "0.5"} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
            </LinearGradient>
          </Defs>

          <Rect x={0} y={0} width={width} height={edgeY + 2} fill={`url(#scrim${id})`} />
          <Path d={glassPath} fill={`url(#glass${id})`} />
          {isDark ? <Path d={glassPath} fill={`url(#glow${id})`} /> : null}
          <Path d={topCurve} fill="none" stroke={`url(#rim${id})`} strokeWidth={1.5} />
          <Path
            d={topCurve}
            fill="none"
            stroke={`url(#shine${id})`}
            strokeWidth={1}
            transform="translate(0 2.5)"
          />
        </Svg>
      ) : null}

      <View
        pointerEvents="box-none"
        style={[styles.tabContentWrap, { paddingTop: edgeY, paddingBottom: bottomInset }]}
      >
        <View
          accessibilityRole="tablist"
          style={styles.tabRow}
          onLayout={(e) => {
            const next = e.nativeEvent.layout.width;
            setRowWidth((prev) => (prev === next ? prev : next));
          }}
        >
          {activeIndex >= 0 && colWidth > 0 ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.tabPill,
                isDark ? styles.tabPillDark : styles.tabPillLight,
                {
                  width: Math.max(0, colWidth - TAB_PILL_INSET * 2),
                  transform: [{ translateX: slideX }],
                },
              ]}
            />
          ) : null}

          {items.map((item) => {
            const active = item.key === activeKey;
            const color = active ? activeColor : inactiveColor;
            return (
              <Pressable
                key={item.key}
                onPress={() => onSelect(item.key)}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                style={styles.tabItem}
              >
                {({ pressed }) => (
                  <View style={[styles.tabItemInner, pressed && styles.pressed]}>
                    <Icon name={item.icon} size={22} color={color} />
                    <Txt
                      weight={active ? "bold" : "semibold"}
                      size={12}
                      color={color}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      maxFontSizeMultiplier={1.3}
                      style={[
                        styles.tabLabel,
                        isDark && !active ? styles.tabLabelDarkShadow : undefined,
                      ]}
                    >
                      {item.label}
                    </Txt>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export interface GlassSideNavItem {
  key: string;
  label: string;
  icon: IconName;
}

export interface GlassSideNavProps {
  items: GlassSideNavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

let lastSideLayouts: Record<string, { y: number; height: number }> = {};

/** Thanh điều hướng bên dạng kính tối tráng gương cho màn máy tính bảng nằm ngang. */
export function GlassSideNav({
  items,
  activeKey,
  onSelect,
  header,
  footer,
  style,
}: GlassSideNavProps) {
  const reduce = useReduceMotion();
  const [layouts, setLayouts] = useState(() => lastSideLayouts);
  const slideY = useRef(new Animated.Value(lastSidePillY ?? 0)).current;
  const mountedRef = useRef(false);

  const activeLayout = layouts[activeKey];

  useEffect(() => {
    if (!activeLayout) return;
    if (reduce === true) {
      mountedRef.current = true;
      lastSidePillY = activeLayout.y;
      slideY.stopAnimation();
      slideY.setValue(activeLayout.y);
      return;
    }
    if (!mountedRef.current) {
      mountedRef.current = true;
      const prevY = lastSidePillY;
      lastSidePillY = activeLayout.y;
      if (prevY !== null && prevY !== activeLayout.y) {
        slideY.stopAnimation();
        slideY.setValue(prevY);
        const anim = Animated.timing(slideY, {
          toValue: activeLayout.y,
          duration: SLIDE_MS,
          easing: SLIDE_EASE,
          useNativeDriver: true,
        });
        anim.start();
        return () => anim.stop();
      }
      slideY.stopAnimation();
      slideY.setValue(activeLayout.y);
      return;
    }
    lastSidePillY = activeLayout.y;
    const anim = Animated.timing(slideY, {
      toValue: activeLayout.y,
      duration: SLIDE_MS,
      easing: SLIDE_EASE,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [activeLayout, reduce, slideY]);

  const handleItemLayout = (key: string) => (e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    setLayouts((prev) => {
      const cur = prev[key];
      if (cur && cur.y === y && cur.height === height) return prev;
      lastSideLayouts = { ...prev, [key]: { y, height } };
      return lastSideLayouts;
    });
  };

  return (
    <GlassSurface memoKey="side" tone="dark" radius={28} style={[styles.sideSurface, style]}>
      <View style={styles.sideInner}>
        {header ? <View style={styles.sideHeader}>{header}</View> : null}

        <View accessibilityRole="tablist" style={styles.sideList}>
          {activeLayout ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.sidePill,
                {
                  height: activeLayout.height,
                  transform: [{ translateY: slideY }],
                },
              ]}
            />
          ) : null}

          {items.map((item) => {
            const active = item.key === activeKey;
            const color = active ? colors.vangDong : colors.trangNga;
            return (
              <Pressable
                key={item.key}
                onLayout={handleItemLayout(item.key)}
                onPress={() => onSelect(item.key)}
                accessibilityRole="tab"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [styles.sideItem, pressed && styles.pressed]}
              >
                <Icon name={item.icon} size={21} color={color} />
                <Txt
                  weight={active ? "semibold" : "medium"}
                  size={15}
                  color={color}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  maxFontSizeMultiplier={1.3}
                  style={styles.sideLabel}
                >
                  {item.label}
                </Txt>
              </Pressable>
            );
          })}
        </View>

        {footer ? <View style={styles.sideFooter}>{footer}</View> : null}
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  surface: {
    position: "relative",
  },
  surfaceShadowDark: {
    shadowColor: "#02120C",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 8,
  },
  surfaceShadowLight: {
    shadowColor: colors.xanhDongCo,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 6,
  },
  tabBarWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    width: "100%",
  },
  tabContentWrap: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  tabRow: {
    width: "100%",
    maxWidth: TAB_MAX_WIDTH,
    height: GLASS_TAB_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: TAB_ROW_PADDING,
    position: "relative",
  },
  tabPill: {
    position: "absolute",
    top: 6,
    bottom: 6,
    left: TAB_ROW_PADDING + TAB_PILL_INSET,
    borderRadius: 18,
  },
  tabPillDark: {
    backgroundColor: "rgba(6,40,28,0.62)",
    borderWidth: 1,
    borderColor: "rgba(247,209,128,0.48)",
  },
  tabPillLight: {
    backgroundColor: "rgba(7,91,60,0.12)",
    borderWidth: 1,
    borderColor: "rgba(7,91,60,0.18)",
  },
  tabItem: {
    flex: 1,
    minHeight: 44,
    alignSelf: "stretch",
    alignItems: "center",
    justifyContent: "center",
  },
  tabItemInner: {
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    alignSelf: "stretch",
  },
  tabLabel: {
    alignSelf: "stretch",
    textAlign: "center",
    paddingHorizontal: 2,
  },
  tabLabelDarkShadow: {
    textShadowColor: "rgba(6,40,28,0.55)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  sideSurface: {
    flex: 1,
  },
  sideInner: {
    flex: 1,
    padding: 12,
    justifyContent: "space-between",
  },
  sideHeader: {
    paddingHorizontal: 4,
    paddingTop: 6,
    paddingBottom: 16,
  },
  sideList: {
    flex: 1,
    gap: 6,
    position: "relative",
  },
  sidePill: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    borderRadius: 16,
    backgroundColor: "rgba(6,40,28,0.62)",
    borderWidth: 1,
    borderColor: "rgba(247,209,128,0.5)",
  },
  sideItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
  },
  sideLabel: {
    flex: 1,
  },
  sideFooter: {
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,253,247,0.14)",
  },
  pressed: {
    opacity: 0.78,
  },
});
