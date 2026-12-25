import React, { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Logo, Txt, useReduceMotion } from "@ticketbus/ui-mobile";

const SIZE = 232;
/** Đủ để đèn bật và sáng hết kính; trang chủ tải song song ở dưới nên khách không chờ thêm. */
const LIGHT_MS = 700;
const LAMP = SIZE * 0.064;
/** Màu đèn trong logo khi bật, sáng hơn vàng đồng. */
const LAMP_ON = "#FFD98A";

/** Màn mở app: xe bật đèn, ánh sáng dâng lên kính, bảng trên nóc chạy tới khi `ready`. */
export function Opening({ ready, onShown }: { ready: boolean; onShown: () => void }) {
  const reduce = useReduceMotion();
  const [shown, setShown] = useState(false);
  const [lit, setLit] = useState(false);
  const [gone, setGone] = useState(false);
  const lamp = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(0)).current;
  const sign = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;

  const show = useCallback(() => {
    setShown(true);
    onShown();
  }, [onShown]);

  useEffect(() => {
    // Ảnh không báo đã tải thì vẫn phải mở app
    const id = setTimeout(show, 600);
    return () => clearTimeout(id);
  }, [show]);

  useEffect(() => {
    if (!shown || reduce === null) return undefined;
    if (reduce) {
      lamp.setValue(1);
      rise.setValue(1);
      sign.setValue(1);
      setLit(true);
      return undefined;
    }
    const start = Animated.parallel([
      Animated.sequence([
        Animated.timing(lamp, { toValue: 0.9, duration: 90, useNativeDriver: true }),
        Animated.timing(lamp, { toValue: 0.3, duration: 60, useNativeDriver: true }),
        Animated.timing(lamp, { toValue: 1, duration: 110, useNativeDriver: true }),
      ]),
      Animated.timing(rise, {
        toValue: 1,
        delay: 150,
        duration: LIGHT_MS - 150,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    const wait = Animated.loop(
      Animated.sequence([
        Animated.timing(sign, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(300),
      ]),
    );
    start.start(({ finished }) => {
      if (!finished) return;
      setLit(true);
      wait.start();
    });
    return () => {
      start.stop();
      wait.stop();
    };
  }, [shown, reduce, lamp, rise, sign]);

  useEffect(() => {
    if (!ready || !lit) return;
    Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setGone(true));
  }, [ready, lit, fade]);

  if (gone) return null;

  // Cửa sổ trượt lên, ảnh bên trong trượt ngược lại: ảnh đứng yên và lộ dần từ dưới
  const windowY = rise.interpolate({ inputRange: [0, 1], outputRange: [SIZE, 0] });
  const imageY = rise.interpolate({ inputRange: [0, 1], outputRange: [-SIZE, 0] });
  const signX = sign.interpolate({ inputRange: [0, 1], outputRange: [-SIZE * 0.2, 0] });

  return (
    <Animated.View
      style={[styles.screen, { opacity: fade }]}
      // Mờ cả khối một lần, không thì lớp tối quanh xe lộ thành ô vuông
      needsOffscreenAlphaCompositing
      accessible
      accessibilityLabel="Đang mở TicketBus"
      accessibilityRole="progressbar"
    >
      <View style={styles.bus}>
        <Logo size={SIZE} onLoadEnd={show} />
        <View style={styles.dark} />
        <Animated.View style={[styles.window, { transform: [{ translateY: windowY }] }]}>
          <Animated.View style={{ transform: [{ translateY: imageY }] }}>
            <Logo size={SIZE} />
          </Animated.View>
        </Animated.View>
        <Animated.View style={[styles.lamp, styles.lampLeft, { opacity: lamp }]} />
        <Animated.View style={[styles.lamp, styles.lampRight, { opacity: lamp }]} />
        <View style={styles.sign}>
          <Animated.View style={[styles.signOn, { transform: [{ translateX: signX }] }]} />
        </View>
      </View>
      <Txt weight="bold" size={30} color={colors.trangNga}>
        TicketBus
      </Txt>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    gap: 26,
    backgroundColor: colors.xanhDongCo,
  },
  bus: { width: SIZE, height: SIZE, overflow: "hidden" },
  dark: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.xanhDongCo, opacity: 0.72 },
  window: { ...StyleSheet.absoluteFillObject, overflow: "hidden" },
  // Vị trí đèn và bảng đo trên logo-chinh-512.png
  lamp: { position: "absolute", top: SIZE * 0.809, width: LAMP, height: LAMP, borderRadius: LAMP / 2, backgroundColor: LAMP_ON },
  lampLeft: { left: SIZE * 0.224 },
  lampRight: { left: SIZE * 0.712 },
  sign: {
    position: "absolute",
    left: SIZE * 0.4,
    top: SIZE * 0.082,
    width: SIZE * 0.2,
    height: SIZE * 0.025,
    borderRadius: 3,
    backgroundColor: "#0A3B29",
    overflow: "hidden",
  },
  signOn: { flex: 1, borderRadius: 3, backgroundColor: LAMP_ON },
});
