import React, { useEffect, useId, useRef, useState } from "react";
import { Animated, Easing, Image, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { colors } from "@ticketbus/tokens";
import { Logo } from "./Logo";
import { LogoWings } from "./LogoWings";
import { useReduceMotion } from "./motion";

const FRAME = 512;
// Vị trí trống tròn trên khung 512x512 (tâm đúng tại 256, 228)
const DRUM_X = 106.75;
const DRUM_Y = 78.75;
const DRUM_SIZE = 298.5;
// Vùng dọc của đất liền trên khung 512x512, để lộ từ Bắc xuống Nam khớp web
const LAND_TOP = 94;
const LAND_HEIGHT = 266;
// Gốc biến đổi thân xe nằm dưới bánh xe (256, 509)
const BUS_PIVOT_Y = 509;
const BUS_START_SCALE = 0.42;

const LAMP_HOT = "#F9ECD1";
const LAMP_MID = "#F1CE88";
const LAMP_OFF_COLOR = "#03160F";

const EASE_ARRIVE = Easing.bezier(0.22, 1, 0.36, 1);
const EASE_DRUM = Easing.bezier(0.45, 0.05, 0.2, 1);
const EASE_SOUTH = Easing.bezier(0.45, 0, 0.3, 1);
const EASE_WINK = Easing.inOut(Easing.ease);

const IMG_LOGO = require("../assets/logo-chinh.png");
const IMG_SHADE = require("../assets/logo-lop/than-toi.png");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const IMG_DRUM = require("../assets/logo-lop/trong.webp");
const IMG_UNLIT = require("../assets/logo-lop/ban-do-toi.png");
const IMG_LAND = require("../assets/logo-lop/dat-lien.png");
const IMG_ISLANDS = require("../assets/logo-lop/dao.png");

export interface LogoIntroProps {
  /** Bề rộng logo thân xe. Đôi cánh bung ra rộng gấp 1,8 lần và nằm tràn hai bên. */
  size?: number;
  /** true: chạy hoạt ảnh như web; false: hiện ngay hình cuối kèm cánh mở. */
  play?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Logo động cho màn đăng nhập: xe vào bến, trống xoay một vòng, bản đồ sáng, nháy đèn, bung cánh. */
export function LogoIntro({ size = 200, play = true, style }: LogoIntroProps) {
  const id = useId().replace(/:/g, "");
  const gradId = `lamp${id}`;
  const reduce = useReduceMotion();
  const showStatic = !play || reduce === true;

  const [settled, setSettled] = useState(showStatic);
  const [wingsOpen, setWingsOpen] = useState(showStatic);

  const busScale = useRef(new Animated.Value(BUS_START_SCALE)).current;
  const busOpacity = useRef(new Animated.Value(0)).current;
  const shadeOpacity = useRef(new Animated.Value(0.8)).current;
  const drumSpin = useRef(new Animated.Value(0)).current;
  const drumOpacity = useRef(new Animated.Value(1)).current;
  const unlitOpacity = useRef(new Animated.Value(1)).current;
  const mapReveal = useRef(new Animated.Value(0)).current;
  const islandsOpacity = useRef(new Animated.Value(0)).current;
  const beamOpacity = useRef(new Animated.Value(0)).current;
  const lampOffOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (showStatic) {
      setSettled(true);
      setWingsOpen(true);
      return undefined;
    }
    if (reduce === null) return undefined;

    setSettled(false);
    setWingsOpen(false);
    busScale.setValue(BUS_START_SCALE);
    busOpacity.setValue(0);
    shadeOpacity.setValue(0.8);
    drumSpin.setValue(0);
    drumOpacity.setValue(1);
    unlitOpacity.setValue(1);
    mapReveal.setValue(0);
    islandsOpacity.setValue(0);
    beamOpacity.setValue(0);
    lampOffOpacity.setValue(0);

    const wingTimer = setTimeout(() => setWingsOpen(true), 2950);

    const timeline = Animated.parallel([
      // Xe vào bến: từ scale 0.42 mờ lên scale 1 (1000ms)
      Animated.timing(busScale, {
        toValue: 1,
        duration: 1000,
        easing: EASE_ARRIVE,
        useNativeDriver: true,
      }),
      Animated.timing(busOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      // Bóng tối thân xe mờ dần từ 0.8 (500ms, trễ 1000ms)
      Animated.timing(shadeOpacity, {
        toValue: 0,
        delay: 1000,
        duration: 500,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      // Trống xoay -360deg về 0 (1900ms, trễ 1100ms), mờ đi lúc 3000ms (250ms)
      Animated.timing(drumSpin, {
        toValue: 1,
        delay: 1100,
        duration: 1900,
        easing: EASE_DRUM,
        useNativeDriver: true,
      }),
      Animated.timing(drumOpacity, {
        toValue: 0,
        delay: 3000,
        duration: 250,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      // Đất liền lộ từ Bắc xuống Nam (1000ms, trễ 2100ms)
      Animated.timing(mapReveal, {
        toValue: 1,
        delay: 2100,
        duration: 1000,
        easing: EASE_SOUTH,
        useNativeDriver: true,
      }),
      // Các đảo vàng hiện lúc 2250ms (400ms)
      Animated.timing(islandsOpacity, {
        toValue: 1,
        delay: 2250,
        duration: 400,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      // Ẩn bản đồ tối khi đất liền và đảo đã sáng
      Animated.timing(unlitOpacity, {
        toValue: 0,
        delay: 3100,
        duration: 150,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
      // Đèn pha: sáng khi xe tới, hạ nhẹ rồi nháy 2 cái lúc 3300ms trong 1000ms (< 3 lần/giây)
      Animated.sequence([
        Animated.timing(beamOpacity, { toValue: 1, duration: 225, easing: Easing.linear, useNativeDriver: true }),
        Animated.delay(705),
        Animated.timing(beamOpacity, { toValue: 0.34, duration: 570, easing: Easing.linear, useNativeDriver: true }),
        Animated.delay(1800),
        Animated.timing(beamOpacity, { toValue: 0, duration: 120, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(beamOpacity, { toValue: 1, duration: 160, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(beamOpacity, { toValue: 0, duration: 200, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(beamOpacity, { toValue: 1, duration: 180, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(beamOpacity, { toValue: 0, duration: 340, easing: EASE_WINK, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.delay(3300),
        Animated.timing(lampOffOpacity, { toValue: 0.8, duration: 120, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(lampOffOpacity, { toValue: 0, duration: 160, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(lampOffOpacity, { toValue: 0.8, duration: 200, easing: EASE_WINK, useNativeDriver: true }),
        Animated.timing(lampOffOpacity, { toValue: 0, duration: 180, easing: EASE_WINK, useNativeDriver: true }),
      ]),
    ]);

    timeline.start(({ finished }) => {
      if (finished) setSettled(true);
    });

    return () => {
      clearTimeout(wingTimer);
      timeline.stop();
    };
  }, [
    showStatic,
    reduce,
    busScale,
    busOpacity,
    shadeOpacity,
    drumSpin,
    drumOpacity,
    unlitOpacity,
    mapReveal,
    islandsOpacity,
    beamOpacity,
    lampOffOpacity,
  ]);

  const k = size / FRAME;
  const wingOffsetLeft = -size * 0.4;
  const pivotOffsetY = (BUS_PIVOT_Y - FRAME / 2) * k;
  const busTranslateY = busScale.interpolate({
    inputRange: [BUS_START_SCALE, 1],
    outputRange: [pivotOffsetY * (1 - BUS_START_SCALE), 0],
  });
  const drumRotate = drumSpin.interpolate({
    inputRange: [0, 1],
    outputRange: ["-360deg", "0deg"],
  });
  const landWindowY = mapReveal.interpolate({
    inputRange: [0, 1],
    outputRange: [-LAND_HEIGHT * k, 0],
  });
  const landImageY = mapReveal.interpolate({
    inputRange: [0, 1],
    outputRange: [LAND_HEIGHT * k, 0],
  });

  // Đợi đọc xong tùy chọn giảm chuyển động rồi mới hiện khi đang chạy hoạt ảnh
  const waitingReduce = play && reduce === null;

  return (
    <View
      style={[styles.root, { width: size, height: size }, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Logo TicketBus"
    >
      <View
        style={[styles.layers, waitingReduce && styles.hidden]}
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
      >
        <LogoWings
          size={size}
          open={wingsOpen}
          immediate={showStatic}
          style={{ position: "absolute", left: wingOffsetLeft, top: 0 }}
        />
        {settled ? (
          <Logo size={size} />
        ) : (
          <Animated.View
            needsOffscreenAlphaCompositing
            style={[
              styles.bus,
              {
                width: size,
                height: size,
                opacity: busOpacity,
                transform: [{ translateY: busTranslateY }, { scale: busScale }],
              },
            ]}
          >
            <Image source={IMG_LOGO} style={{ width: size, height: size }} resizeMode="contain" />
            <Animated.Image
              source={IMG_SHADE}
              style={[styles.layer, { width: size, height: size, opacity: shadeOpacity }]}
              resizeMode="contain"
            />
            <Animated.Image
              source={IMG_DRUM}
              style={[
                styles.layer,
                {
                  left: DRUM_X * k,
                  top: DRUM_Y * k,
                  width: DRUM_SIZE * k,
                  height: DRUM_SIZE * k,
                  opacity: drumOpacity,
                  transform: [{ rotate: drumRotate }],
                },
              ]}
              resizeMode="contain"
            />
            <Animated.Image
              source={IMG_UNLIT}
              style={[styles.layer, { width: size, height: size, opacity: unlitOpacity }]}
              resizeMode="contain"
            />
            <Animated.View
              style={[
                styles.landWindow,
                {
                  top: LAND_TOP * k,
                  width: size,
                  height: LAND_HEIGHT * k,
                  transform: [{ translateY: landWindowY }],
                },
              ]}
            >
              <Animated.Image
                source={IMG_LAND}
                style={[
                  styles.layer,
                  {
                    top: -LAND_TOP * k,
                    width: size,
                    height: size,
                    transform: [{ translateY: landImageY }],
                  },
                ]}
                resizeMode="contain"
              />
            </Animated.View>
            <Animated.Image
              source={IMG_ISLANDS}
              style={[styles.layer, { width: size, height: size, opacity: islandsOpacity }]}
              resizeMode="contain"
            />
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: lampOffOpacity }]}>
              <Svg key={`off-${size}`} width={size} height={size} viewBox={`0 0 ${FRAME} ${FRAME}`}>
                <Circle cx="130.7" cy="430.5" r="16.5" fill={LAMP_OFF_COLOR} />
                <Circle cx="381.3" cy="430.5" r="16.5" fill={LAMP_OFF_COLOR} />
              </Svg>
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: beamOpacity }]}>
              <Svg key={`beam-${size}`} width={size} height={size} viewBox={`0 0 ${FRAME} ${FRAME}`}>
                <Defs>
                  <RadialGradient id={`${gradId}l`} gradientUnits="userSpaceOnUse" cx="130.5" cy="430.5" r="62">
                    <Stop offset="0" stopColor={LAMP_HOT} stopOpacity="1" />
                    <Stop offset="0.22" stopColor={LAMP_MID} stopOpacity="0.75" />
                    <Stop offset="0.55" stopColor={colors.vangDong} stopOpacity="0.2" />
                    <Stop offset="1" stopColor={colors.vangDong} stopOpacity="0" />
                  </RadialGradient>
                  <RadialGradient id={`${gradId}r`} gradientUnits="userSpaceOnUse" cx="381" cy="430.5" r="62">
                    <Stop offset="0" stopColor={LAMP_HOT} stopOpacity="1" />
                    <Stop offset="0.22" stopColor={LAMP_MID} stopOpacity="0.75" />
                    <Stop offset="0.55" stopColor={colors.vangDong} stopOpacity="0.2" />
                    <Stop offset="1" stopColor={colors.vangDong} stopOpacity="0" />
                  </RadialGradient>
                </Defs>
                <Circle cx="130.5" cy="430.5" r="62" fill={`url(#${gradId}l)`} />
                <Circle cx="381" cy="430.5" r="62" fill={`url(#${gradId}r)`} />
              </Svg>
            </Animated.View>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { overflow: "visible" },
  layers: { ...StyleSheet.absoluteFillObject, overflow: "visible" },
  hidden: { opacity: 0 },
  bus: { overflow: "visible" },
  layer: { position: "absolute", left: 0, top: 0 },
  landWindow: { position: "absolute", left: 0, overflow: "hidden" },
});
