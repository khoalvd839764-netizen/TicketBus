import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Stop } from "react-native-svg";
import { colors } from "@ticketbus/tokens";
import { Logo, LogoShade, LogoWings, Txt, useReduceMotion } from "@ticketbus/ui-mobile";

const SIZE = 232;
/** Đủ để đèn bật và sáng hết kính; trang chủ tải song song ở dưới nên khách không chờ thêm. */
const LIGHT_MS = 700;
/** Cho cánh bung khi ánh sáng đã gần dâng hết để rút tổng thời gian mở app còn khoảng 1,5 giây. */
const WINGS_DELAY_MS = 500;
const LAMP = SIZE * 0.064;
/** Màu đèn trong logo khi bật, sáng hơn vàng đồng. */
const LAMP_ON = "#FFD98A";
const LAMP_HOT = "#F9ECD1";
const LAMP_MID = "#F1CE88";
const SLOW_WAIT_MS = 2500;
const EXIT_MS = 400;
const SIGNED_OUT_FADE_MS = 150;
const BEAT_CYCLE_MS = 7500;
const EXIT_EASING = Easing.bezier(0.3, 0.9, 0.25, 1);

// Nhịp chớp đối đáp hai đèn theo tb-logo-beat-left / right trên web (chu kỳ 7,5 giây)
const BEAT_LEFT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1.2, 1],
  [6, 0],
  [13.3, 0],
  [14.5, 1],
  [19, 0],
  [29.3, 0],
  [30.5, 1],
  [34.5, 0],
  [36, 0],
  [37.2, 1],
  [41, 0],
  [44, 0],
  [47, 1],
  [66, 0],
  [100, 0],
];

const BEAT_RIGHT: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [6.7, 0],
  [7.9, 1],
  [12.5, 0],
  [20, 0],
  [21.2, 1],
  [26, 0],
  [29.3, 0],
  [30.5, 1],
  [34.5, 0],
  [36, 0],
  [37.2, 1],
  [41, 0],
  [44, 0],
  [47, 1],
  [66, 0],
  [100, 0],
];

function beatSequence(value: Animated.Value, frames: ReadonlyArray<readonly [number, number]>) {
  const steps: Animated.CompositeAnimation[] = [];
  for (let i = 1; i < frames.length; i++) {
    const [prevPct] = frames[i - 1];
    const [pct, opacity] = frames[i];
    const duration = Math.round(((pct - prevPct) / 100) * BEAT_CYCLE_MS);
    steps.push(Animated.timing(value, { toValue: opacity, duration, easing: Easing.linear, useNativeDriver: true }));
  }
  return Animated.sequence(steps);
}

type Mode = "wait" | "in" | "out";

/** Màn mở app: chờ xác định phiên trên nền xanh đồng cổ, đã đăng nhập mới chạy đèn và bung cánh. */
export function Opening({ ready, signedIn, onShown }: { ready: boolean; signedIn: boolean; onShown: () => void }) {
  const id = useId().replace(/:/g, "");
  const beatGradId = `beat${id}`;
  const { height: windowHeight } = useWindowDimensions();
  const reduce = useReduceMotion();

  const [mode, setMode] = useState<Mode>("wait");
  const [logoLoaded, setLogoLoaded] = useState(false);
  const [lit, setLit] = useState(false);
  const [wingsOpen, setWingsOpen] = useState(false);
  const [wingsDone, setWingsDone] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [gone, setGone] = useState(false);

  const shownRef = useRef(false);
  const exitStartedRef = useRef(false);
  const mountedRef = useRef(true);
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const lamp = useRef(new Animated.Value(0)).current;
  const rise = useRef(new Animated.Value(0)).current;
  const sign = useRef(new Animated.Value(0)).current;
  const bgFade = useRef(new Animated.Value(1)).current;
  const clusterFade = useRef(new Animated.Value(1)).current;
  const wingsY = useRef(new Animated.Value(0)).current;
  const wingsFade = useRef(new Animated.Value(1)).current;
  const beatLeft = useRef(new Animated.Value(0)).current;
  const beatRight = useRef(new Animated.Value(0)).current;

  const show = useCallback(() => {
    if (shownRef.current) return;
    shownRef.current = true;
    onShown();
  }, [onShown]);

  useEffect(() => {
    // Ảnh hoặc layout không báo kịp thì vẫn phải ẩn splash
    const timer = setTimeout(show, 600);
    return () => clearTimeout(timer);
  }, [show]);

  // Chốt nhánh một lần khi đã biết chắc trạng thái đăng nhập (signedIn hoặc ready)
  useEffect(() => {
    if (mode !== "wait") return;
    if (signedIn) setMode("in");
    else if (ready) setMode("out");
  }, [mode, signedIn, ready]);

  // Khi vào nhánh đã đăng nhập, vẫn cho chạy nếu ảnh logo chưa gọi onLoadEnd kịp
  useEffect(() => {
    if (mode !== "in" || logoLoaded) return undefined;
    const timer = setTimeout(() => setLogoLoaded(true), 600);
    return () => clearTimeout(timer);
  }, [mode, logoLoaded]);

  // Nhánh chưa đăng nhập: chỉ mờ nhanh nền xanh đồng cổ để LogoIntro ở màn đăng nhập chạy phần chính
  useEffect(() => {
    if (mode !== "out" || reduce === null) return undefined;
    if (reduce) {
      show();
      setGone(true);
      return undefined;
    }
    setExiting(true);
    const anim = Animated.timing(bgFade, {
      toValue: 0,
      duration: SIGNED_OUT_FADE_MS,
      easing: Easing.out(Easing.ease),
      useNativeDriver: true,
    });
    anim.start(() => {
      if (mountedRef.current) setGone(true);
    });
    return () => anim.stop();
  }, [mode, reduce, bgFade, show]);

  // Nhánh đã đăng nhập: đèn + ánh sáng dâng 700ms; cánh bắt đầu bung ở mốc 500ms
  useEffect(() => {
    if (mode !== "in" || !logoLoaded || reduce === null) return undefined;
    if (reduce) {
      lamp.setValue(1);
      rise.setValue(1);
      sign.setValue(1);
      setLit(true);
      setWingsOpen(true);
      setWingsDone(true);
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
    const wingsTimer = setTimeout(() => {
      if (mountedRef.current) setWingsOpen(true);
    }, WINGS_DELAY_MS);
    start.start(({ finished }) => {
      if (!finished) return;
      setLit(true);
      wait.start();
    });
    return () => {
      clearTimeout(wingsTimer);
      start.stop();
      wait.stop();
    };
  }, [mode, logoLoaded, reduce, lamp, rise, sign]);

  // Mạng chậm: chờ quá 2,5 giây sau khi cánh mở thì hai đèn chớp theo nhịp trống, dừng khi ready
  useEffect(() => {
    if (mode !== "in" || !wingsDone || ready || reduce !== false) {
      beatLeft.setValue(0);
      beatRight.setValue(0);
      return undefined;
    }
    let loop: Animated.CompositeAnimation | null = null;
    const timer = setTimeout(() => {
      loop = Animated.parallel([
        Animated.loop(beatSequence(beatLeft, BEAT_LEFT)),
        Animated.loop(beatSequence(beatRight, BEAT_RIGHT)),
      ]);
      loop.start();
    }, SLOW_WAIT_MS);
    return () => {
      clearTimeout(timer);
      loop?.stop();
      beatLeft.setValue(0);
      beatRight.setValue(0);
    };
  }, [mode, wingsDone, ready, reduce, beatLeft, beatRight]);

  // Đã đăng nhập: cánh bung xong và ready thì mờ cụm xe, đôi cánh trượt xuống đáy màn trong 400ms
  useEffect(() => {
    if (mode !== "in" || !ready || !lit || !wingsDone || exitStartedRef.current) return undefined;
    exitStartedRef.current = true;
    if (reduce) {
      show();
      setGone(true);
      return undefined;
    }
    setExiting(true);
    const drop = Math.max(260, windowHeightRef.current / 2 - 40);
    const exit = Animated.parallel([
      Animated.timing(clusterFade, {
        toValue: 0,
        duration: 250,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(bgFade, {
        toValue: 0,
        duration: EXIT_MS,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
      Animated.timing(wingsY, {
        toValue: drop,
        duration: EXIT_MS,
        easing: EXIT_EASING,
        useNativeDriver: true,
      }),
      Animated.timing(wingsFade, {
        toValue: 0,
        duration: EXIT_MS,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }),
    ]);
    exit.start(() => {
      if (mountedRef.current) setGone(true);
    });
    return () => exit.stop();
  }, [mode, ready, lit, wingsDone, reduce, clusterFade, bgFade, wingsY, wingsFade, show]);

  if (gone) return null;

  // Cửa sổ trượt lên, ảnh bên trong trượt ngược lại: ảnh đứng yên và lộ dần từ dưới
  const windowY = rise.interpolate({ inputRange: [0, 1], outputRange: [SIZE, 0] });
  const imageY = rise.interpolate({ inputRange: [0, 1], outputRange: [-SIZE, 0] });
  const signX = sign.interpolate({ inputRange: [0, 1], outputRange: [-SIZE * 0.2, 0] });

  return (
    <View
      style={styles.screen}
      pointerEvents={exiting ? "none" : "auto"}
      accessible={mode === "in" && !exiting}
      accessibilityLabel={mode === "in" ? "Đang mở TicketBus" : undefined}
      accessibilityRole={mode === "in" ? "progressbar" : undefined}
    >
      <Animated.View style={[styles.bg, { opacity: bgFade }]} onLayout={show} />
      {mode === "in" ? (
        <View style={styles.cluster} pointerEvents="none">
          <View style={styles.busSlot}>
            <Animated.View
              style={[
                styles.wings,
                { opacity: wingsFade, transform: [{ translateY: wingsY }] },
              ]}
            >
              <LogoWings
                size={SIZE}
                open={wingsOpen}
                immediate={reduce === true}
                onOpened={() => setWingsDone(true)}
              />
            </Animated.View>
            <Animated.View
              // Mờ cả khối một lần, không thì lớp tối quanh xe lộ thành ô vuông
              needsOffscreenAlphaCompositing
              style={[styles.bus, { opacity: clusterFade }]}
            >
              <Logo
                size={SIZE}
                onLoadEnd={() => {
                  setLogoLoaded(true);
                  show();
                }}
              />
              <LogoShade size={SIZE} opacity={0.72} />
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
            </Animated.View>
            <Animated.View style={[styles.beatWrap, { opacity: clusterFade }]}>
              <Animated.View style={[StyleSheet.absoluteFill, { opacity: beatLeft }]}>
                <Svg width={SIZE} height={SIZE} viewBox="0 0 512 512">
                  <Defs>
                    <RadialGradient id={`${beatGradId}l`} cx="50%" cy="50%" r="50%">
                      <Stop offset="0" stopColor={LAMP_HOT} stopOpacity="1" />
                      <Stop offset="0.22" stopColor={LAMP_MID} stopOpacity="0.75" />
                      <Stop offset="0.55" stopColor={colors.vangDong} stopOpacity="0.2" />
                      <Stop offset="1" stopColor={colors.vangDong} stopOpacity="0" />
                    </RadialGradient>
                  </Defs>
                  <Circle cx="130.5" cy="430.5" r="88" fill={`url(#${beatGradId}l)`} />
                </Svg>
              </Animated.View>
              <Animated.View style={[StyleSheet.absoluteFill, { opacity: beatRight }]}>
                <Svg width={SIZE} height={SIZE} viewBox="0 0 512 512">
                  <Defs>
                    <RadialGradient id={`${beatGradId}r`} cx="50%" cy="50%" r="50%">
                      <Stop offset="0" stopColor={LAMP_HOT} stopOpacity="1" />
                      <Stop offset="0.22" stopColor={LAMP_MID} stopOpacity="0.75" />
                      <Stop offset="0.55" stopColor={colors.vangDong} stopOpacity="0.2" />
                      <Stop offset="1" stopColor={colors.vangDong} stopOpacity="0" />
                    </RadialGradient>
                  </Defs>
                  <Circle cx="381" cy="430.5" r="88" fill={`url(#${beatGradId}r)`} />
                </Svg>
              </Animated.View>
            </Animated.View>
          </View>
          <Animated.View style={{ opacity: clusterFade }}>
            <Txt weight="bold" size={30} color={colors.trangNga}>
              TicketBus
            </Txt>
          </Animated.View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
  },
  bg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.xanhDongCo,
  },
  cluster: { alignItems: "center", gap: 26 },
  busSlot: { width: SIZE, height: SIZE, overflow: "visible" },
  wings: { position: "absolute", left: -SIZE * 0.4, top: 0 },
  beatWrap: { ...StyleSheet.absoluteFillObject, overflow: "visible" },
  bus: { width: SIZE, height: SIZE, overflow: "hidden" },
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
