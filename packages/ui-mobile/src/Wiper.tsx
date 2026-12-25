import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { useReduceMotion } from "./motion";

const W = 80;
const H = 60;
const ARM = 40;
const PIVOT_BOTTOM = 7;

/** Cần gạt nước trên kính xe: dấu hiệu chờ trong màn. */
export function Wiper() {
  const reduce = useReduceMotion();
  const swing = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduce !== false) return undefined;
    const move = (toValue: number) =>
      Animated.timing(swing, { toValue, duration: 750, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    swing.setValue(-1);
    const loop = Animated.loop(Animated.sequence([move(1), move(-1)]));
    loop.start();
    return () => loop.stop();
  }, [reduce, swing]);

  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ["-52deg", "52deg"] });
  return (
    <View style={styles.glass} accessible={false} importantForAccessibility="no-hide-descendants">
      {/* Khung cao gấp đôi cần gạt, nên tâm xoay nằm đúng ở trục */}
      <Animated.View style={[styles.arm, { transform: [{ rotate }] }]}>
        <View style={styles.blade} />
        <View style={styles.rod} />
      </Animated.View>
      <View style={styles.pivot} />
    </View>
  );
}

const styles = StyleSheet.create({
  glass: {
    width: W,
    height: H,
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: colors.vangDong,
    backgroundColor: colors.xanhDongCo,
    overflow: "hidden",
  },
  arm: { position: "absolute", left: 0, right: 0, bottom: PIVOT_BOTTOM - ARM, height: ARM * 2, alignItems: "center" },
  blade: { width: 4, height: ARM * 0.55, borderRadius: 2, backgroundColor: colors.vangDong },
  rod: { width: 2, height: ARM * 0.45, backgroundColor: colors.trangNga },
  pivot: {
    position: "absolute",
    bottom: PIVOT_BOTTOM - 3,
    alignSelf: "center",
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.vangDong,
  },
});
