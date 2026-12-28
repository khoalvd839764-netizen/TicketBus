import React, { useRef } from "react";
import { Animated, Easing, Pressable, StyleSheet, Vibration, View } from "react-native";
import { useRouter } from "expo-router";
import { colors } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";
import { usePosApi } from "../../lib/api";

const HOLD_MS = 2000;

/** Nút SOS: phải giữ đủ 2 giây để không chạm nhầm. Đang có báo động thì chạm một cái để mở lại. */
export function SosButton() {
  const router = useRouter();
  const { sos, raiseSos } = usePosApi();
  const open = !!sos && sos.incident?.status !== "RESOLVED" && sos.phase !== "rejected";
  const progress = useRef(new Animated.Value(0)).current;

  const fill = () =>
    Animated.timing(progress, { toValue: 1, duration: HOLD_MS, easing: Easing.linear, useNativeDriver: true }).start();
  const reset = () => {
    progress.stopAnimation();
    progress.setValue(0);
  };
  const fire = () => {
    Vibration.vibrate(400);
    reset();
    void raiseSos();
    router.push("/sos");
  };

  return (
    <Pressable
      style={styles.button}
      onPressIn={open ? undefined : fill}
      onPressOut={reset}
      onPress={open ? () => router.push("/sos") : undefined}
      onLongPress={open ? undefined : fire}
      delayLongPress={HOLD_MS}
      accessibilityRole="button"
      accessibilityLabel={open ? "Mở báo động SOS đang gửi" : "SOS, giữ 2 giây để báo khẩn cấp"}
    >
      {/* Vạch chạy từ trái sang trong lúc giữ */}
      <Animated.View
        style={[
          styles.fill,
          { transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [-WIDTH, 0] }) }] },
        ]}
      />
      <View style={styles.label}>
        <Txt weight="bold" size={14} color={colors.trangNga} leading={1.2} maxFontSizeMultiplier={1.2}>
          {open ? "SOS đang mở" : "SOS giữ 2s"}
        </Txt>
      </View>
    </Pressable>
  );
}

const WIDTH = 112;

const styles = StyleSheet.create({
  button: { width: WIDTH, minHeight: 44, borderRadius: 22, overflow: "hidden", backgroundColor: colors.tuChoi, justifyContent: "center" },
  fill: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(0,0,0,0.35)" },
  label: { alignItems: "center", paddingHorizontal: 6 },
});
