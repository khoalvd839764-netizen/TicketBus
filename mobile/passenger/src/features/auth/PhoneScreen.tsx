import { Backdrop } from "../common/ui";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, LogoIntro, TextInput, Txt, useReduceMotion } from "@ticketbus/ui-mobile";
import { WING_SHEET_BG, WingSheetEdge } from "./WingSheetEdge";
import { hasPhoneIntroPlayed, markPhoneIntroPlayed } from "./introState";

const SHEET_DELAY_MS = 1000;
const SHEET_SLIDE_MS = 620;
const SHEET_EASING = Easing.bezier(0.3, 0.9, 0.25, 1);

export interface PhoneScreenProps {
  phone: string;
  onChangePhone: (value: string) => void;
  error?: string;
  sending?: boolean;
  onSubmit: () => void;
  onBrowseRoutes?: () => void;
}

/** Khung Figma G1 kiểu cánh chim. Chỉ giao diện; gọi API nằm ở route. */
export function PhoneScreen({ phone, onChangePhone, error, sending, onSubmit, onBrowseRoutes }: PhoneScreenProps) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const scroll = useRef<ScrollView>(null);
  const [typing, setTyping] = useState(false);
  // Chỉ chạy logo động một lần mỗi lần mở app; quay lại từ OTP hoặc Tuyến thì hiện ngay hình cuối
  const [playIntro] = useState(() => !hasPhoneIntroPlayed());
  const sheetY = useRef(new Animated.Value(playIntro ? Math.max(height * 0.55, 420) : 0)).current;

  const isShort = height < 700;
  const isTall = height >= 820;
  const maxBusByHeight = height < 620 ? 140 : isShort ? 160 : isTall ? 228 : 200;
  const busSize = Math.min(maxBusByHeight, Math.floor(width / 1.8));

  useEffect(() => {
    if (playIntro) markPhoneIntroPlayed();
  }, [playIntro]);

  useEffect(() => {
    if (!playIntro || reduce === true) {
      sheetY.setValue(0);
      return undefined;
    }
    if (reduce === null) return undefined;
    const anim = Animated.timing(sheetY, {
      toValue: 0,
      delay: SHEET_DELAY_MS,
      duration: SHEET_SLIDE_MS,
      easing: SHEET_EASING,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [playIntro, reduce, sheetY]);

  // Bàn phím mở thì kéo xuống để thấy cả ô nhập lẫn nút Tiếp tục
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => {
      // Nếu khách chạm ô nhập lúc tấm đang lên thì dừng hẳn ở chỗ cuối
      sheetY.stopAnimation();
      sheetY.setValue(0);
      setTyping(true);
      requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [sheetY]);

  return (
    // Tắt khi bàn phím đóng, nếu không Android để lại một dải trống bằng thanh điều hướng ở đáy
    <KeyboardAvoidingView
      style={styles.screen}
      behavior="padding"
      enabled={typing}
      keyboardVerticalOffset={-insets.bottom}
    >
      <Backdrop drum={false} />
      <SystemBars style={{ statusBar: "light", navigationBar: "dark" }} />
      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" bounces={false}>
        <View
          style={[
            styles.brand,
            {
              paddingTop: Math.max(insets.top, isShort ? 16 : 24) + (isShort ? 8 : isTall ? 46 : 26),
              gap: isShort ? 12 : 24,
            },
          ]}
        >
          <Txt weight="bold" size={isShort ? 26 : 30} color={colors.trangNga} align="center" leading={1.25}>
            TicketBus
          </Txt>
          <LogoIntro size={busSize} play={playIntro} />
        </View>
        <Animated.View style={[styles.sheet, { transform: [{ translateY: sheetY }] }]}>
          <WingSheetEdge />
          <View
            style={[
              styles.sheetBody,
              {
                paddingTop: isShort ? 8 : 14,
                paddingBottom: insets.bottom + (isShort ? 14 : 20),
              },
            ]}
          >
            <TextInput
              label="Số điện thoại"
              placeholder="09xx xxx xxx"
              value={phone}
              onChangeText={onChangePhone}
              error={error}
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              maxLength={15}
              returnKeyType="done"
              onSubmitEditing={onSubmit}
              onFocus={() => {
                sheetY.stopAnimation();
                sheetY.setValue(0);
              }}
            />
            <View style={[styles.actions, isShort ? styles.actionsShort : styles.actionsTall]}>
              <Button label="Tiếp tục" onPress={onSubmit} loading={sending} />
              {onBrowseRoutes ? (
                <Pressable
                  onPress={onBrowseRoutes}
                  accessibilityRole="button"
                  accessibilityLabel="Xem tuyến và giá"
                  style={({ pressed }) => [styles.browseButton, pressed && styles.browsePressed]}
                >
                  <Txt weight="bold" size={15} color={colors.xanhXeBuyt} align="center">
                    Xem tuyến và giá
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          </View>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  content: { flexGrow: 1 },
  // Bù âm 24dp để bánh xe tựa vào chữ V trên mép tấm nhập như mẫu
  brand: { alignItems: "center", paddingHorizontal: 24, marginBottom: -24 },
  sheet: { flexGrow: 1 },
  sheetBody: {
    flexGrow: 1,
    paddingHorizontal: 22,
    backgroundColor: WING_SHEET_BG,
  },
  actions: { flexGrow: 1, justifyContent: "flex-end", gap: 4 },
  actionsTall: { paddingTop: 28 },
  actionsShort: { paddingTop: 14 },
  browseButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  browsePressed: { opacity: 0.7 },
});
