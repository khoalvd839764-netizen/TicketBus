import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { useReduceMotion } from "@ticketbus/ui-mobile";

const BAND = 70;

/** Ánh đèn đường lướt qua mặt kính khi đang tải. */
export function Glare({ radius }: { radius: number }) {
  const reduce = useReduceMotion();
  const [width, setWidth] = useState(0);
  const [focused, setFocused] = useState(true);
  const pass = useRef(new Animated.Value(0)).current;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    if (reduce !== false || !width || !focused) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pass, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(500),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduce, width, focused, pass]);

  const translateX = pass.interpolate({ inputRange: [0, 1], outputRange: [-BAND * 2, width + BAND] });
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.clip, { borderRadius: radius }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      <Animated.View style={[styles.band, { transform: [{ translateX }, { rotate: "18deg" }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  band: { position: "absolute", left: 0, top: "-25%", width: BAND, height: "150%", backgroundColor: colors.trangNga, opacity: 0.13 },
});
