import React, { useEffect, useId, useRef } from "react";
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { glass } from "@ticketbus/tokens";

/** Tỷ lệ chiều rộng khung cánh (360) so với bề rộng thân xe (200) theo mẫu demo/mo-app-dang-nhap.html. */
export const WINGS_WIDTH_RATIO = 360 / 200;

const VIEW_W = 360;
const VIEW_H = 200;
const BUS_W = 200;
const PIVOT_Y = 130;
const START_SCALE = 0.2;
const FEATHER_MS = 500;
const STAGGER_MS = 70;
const BURST_EASING = Easing.bezier(0.2, 1.15, 0.35, 1);

/** Ba phiến lông mỗi bên; nửa phải soi gương nửa trái quanh trục giữa x = 180. */
const FEATHERS: ReadonlyArray<{ path: string; opacity: number }> = [
  {
    path: "M 70 128 C 92 104 116 100 140 108 C 156 114 168 124 178 138 C 158 126 140 121 122 122 C 102 123 86 132 72 146 Z",
    opacity: 1,
  },
  {
    path: "M 70 104 C 92 78 116 72 138 79 C 152 84 162 92 171 104 C 153 95 137 92 120 94 C 101 97 86 106 72 122 Z",
    opacity: 0.78,
  },
  {
    path: "M 70 80 C 90 54 110 47 130 53 C 142 57 151 64 158 74 C 142 67 128 66 113 69 C 96 73 84 82 72 98 Z",
    opacity: 0.55,
  },
];

function mirrorPath(d: string, side: -1 | 1): string {
  let i = 0;
  return d.replace(/-?\d+(\.\d+)?/g, (n) => (i++ % 2 ? n : String(180 + side * Number(n))));
}

const FEATHER_PAIRS = FEATHERS.map((f) => ({
  left: mirrorPath(f.path, -1),
  right: mirrorPath(f.path, 1),
  opacity: f.opacity,
}));

export interface LogoWingsProps {
  /** Bề rộng thân xe ở giữa; toàn khung cánh rộng `size * 1.8`. */
  size: number;
  /** Bung đôi cánh. */
  open: boolean;
  /** Hiện thẳng trạng thái cuối, không chạy hoạt ảnh (ví dụ khi quay lại màn đăng nhập). */
  immediate?: boolean;
  /** Báo khi cả ba cặp phiến đã bung xong. */
  onOpened?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Ba cặp phiến lông đồng sau thân xe; mỗi cặp là một Animated.View chứa Svg tĩnh. */
export function LogoWings({ size, open, immediate = false, onOpened, style }: LogoWingsProps) {
  const id = useId().replace(/:/g, "");
  const gradId = `wing${id}`;
  const width = size * WINGS_WIDTH_RATIO;
  const height = size;
  // Gốc biến đổi ở (180, 130) trong khung 360x200; bù translateY từ tâm mặc định (180, 100)
  const pivotOffsetY = (PIVOT_Y - VIEW_H / 2) * (size / BUS_W);

  const scales = useRef(FEATHER_PAIRS.map(() => new Animated.Value(immediate && open ? 1 : START_SCALE))).current;
  const opacities = useRef(FEATHER_PAIRS.map((p) => new Animated.Value(immediate && open ? p.opacity : 0))).current;
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;

  useEffect(() => {
    if (!open) {
      scales.forEach((v) => v.setValue(START_SCALE));
      opacities.forEach((v) => v.setValue(0));
      return undefined;
    }
    if (immediate) {
      scales.forEach((v) => v.setValue(1));
      opacities.forEach((v, i) => v.setValue(FEATHER_PAIRS[i].opacity));
      onOpenedRef.current?.();
      return undefined;
    }
    const anim = Animated.parallel(
      FEATHER_PAIRS.map((pair, i) => {
        const delay = i * STAGGER_MS;
        return Animated.parallel([
          Animated.timing(scales[i], {
            toValue: 1,
            delay,
            duration: FEATHER_MS,
            easing: BURST_EASING,
            useNativeDriver: true,
          }),
          Animated.sequence([
            Animated.delay(delay),
            Animated.timing(opacities[i], {
              toValue: 1,
              duration: FEATHER_MS * 0.4,
              easing: Easing.linear,
              useNativeDriver: true,
            }),
            Animated.timing(opacities[i], {
              toValue: pair.opacity,
              duration: FEATHER_MS * 0.6,
              easing: Easing.linear,
              useNativeDriver: true,
            }),
          ]),
        ]);
      }),
    );
    anim.start(({ finished }) => {
      if (finished) onOpenedRef.current?.();
    });
    return () => anim.stop();
  }, [open, immediate, scales, opacities]);

  return (
    <View
      style={[styles.box, { width, height }, style]}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
    >
      {FEATHER_PAIRS.map((pair, i) => {
        // Khi scale = s quanh tâm (180, 130): dy = pivotOffsetY * (1 - s)
        const translateY = scales[i].interpolate({
          inputRange: [START_SCALE, 1],
          outputRange: [pivotOffsetY * (1 - START_SCALE), 0],
        });
        return (
          <Animated.View
            key={i}
            style={[
              StyleSheet.absoluteFill,
              {
                opacity: opacities[i],
                transform: [{ translateY }, { scale: scales[i] }],
              },
            ]}
          >
            {/* Khóa theo kích thước để tránh lỗi giữ khung cắt Svg cũ trên Android khi đổi màn */}
            <Svg key={`${width}x${height}`} width={width} height={height} viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
              <Defs>
                <LinearGradient id={`${gradId}-${i}`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={VIEW_W} y2="0">
                  <Stop offset="0" stopColor={glass.borderColors[1]} />
                  <Stop offset="0.25" stopColor={glass.borderColors[0]} />
                  <Stop offset="0.75" stopColor={glass.borderColors[0]} />
                  <Stop offset="1" stopColor={glass.borderColors[1]} />
                </LinearGradient>
              </Defs>
              <Path d={pair.left} fill={`url(#${gradId}-${i})`} />
              <Path d={pair.right} fill={`url(#${gradId}-${i})`} />
            </Svg>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: "visible" },
});
