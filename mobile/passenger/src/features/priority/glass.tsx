import React, { useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { colors, radii } from "@ticketbus/tokens";
import { Txt, useReduceMotion } from "@ticketbus/ui-mobile";

/** Tấm kính mờ. `solid`: kính sáng, cho biểu mẫu có chữ tối. */
export function Glass({ children, solid = false, style }: { children: React.ReactNode; solid?: boolean; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.panel, solid ? styles.panelSolid : styles.panelClear, style]}>{children}</View>;
}

/** Thanh chọn tab có miếng kính trượt theo tab đang chọn. */
export function GlassTabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const at = useRef(new Animated.Value(index)).current;

  useEffect(() => {
    if (reduce) at.setValue(index);
    else Animated.spring(at, { toValue: index, useNativeDriver: true, speed: 16, bounciness: 0 }).start();
  }, [at, index, reduce]);

  const item = width / options.length;
  return (
    <View style={[styles.panel, styles.panelClear, styles.tabs]}>
      <View style={styles.tabRow} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width ? (
          <Animated.View style={[styles.thumb, { width: item, transform: [{ translateX: Animated.multiply(at, item) }] }]} />
        ) : null}
        {options.map((o) => (
          <Pressable
            key={o.value}
            style={styles.tab}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: o.value === value }}
          >
            <Txt weight="semibold" size={15} align="center" color={o.value === value ? colors.xanhDongCo : colors.trangNga}>
              {o.label}
            </Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** Nội dung tab mới trượt vào từ phía tab vừa chọn. Chỉ đổi opacity và vị trí nên chạy trên luồng giao diện. */
export function useSlideIn() {
  const reduce = useReduceMotion();
  const progress = useRef(new Animated.Value(1)).current;
  const from = useRef(1);
  const play = (direction: 1 | -1) => {
    if (reduce) return;
    from.current = direction;
    progress.setValue(0);
    Animated.timing(progress, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };
  const style = {
    opacity: progress,
    transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [48 * from.current, 0] }) }],
  };
  return { play, style };
}

const styles = StyleSheet.create({
  panel: { borderRadius: radii.button, borderWidth: 1 },
  panelClear: { backgroundColor: "rgba(255,253,247,0.13)", borderColor: "rgba(255,253,247,0.28)" },
  panelSolid: { backgroundColor: "rgba(255,253,247,0.9)", borderColor: colors.trangNga },
  tabs: { padding: 5 },
  tabRow: { flexDirection: "row" },
  thumb: { position: "absolute", top: 0, bottom: 0, left: 0, borderRadius: radii.button - 5, backgroundColor: "rgba(255,253,247,0.94)" },
  tab: { flex: 1, minHeight: 46, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
});
