import { Backdrop, FROSTED } from "../common/ui";
import React, { useEffect, useRef, useState } from "react";
import { Keyboard, KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii } from "@ticketbus/tokens";
import { Button, Logo, TextInput, Txt } from "@ticketbus/ui-mobile";

export interface PhoneScreenProps {
  phone: string;
  onChangePhone: (value: string) => void;
  error?: string;
  sending?: boolean;
  onSubmit: () => void;
  onBrowseRoutes?: () => void;
}

/** Khung Figma G1. Chỉ giao diện; gọi API nằm ở route. */
export function PhoneScreen({ phone, onChangePhone, error, sending, onSubmit, onBrowseRoutes }: PhoneScreenProps) {
  const insets = useSafeAreaInsets();
  const scroll = useRef<ScrollView>(null);
  const [typing, setTyping] = useState(false);

  // Bàn phím mở thì kéo xuống để thấy cả ô nhập lẫn nút Tiếp tục
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => {
      setTyping(true);
      requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    });
    const hidden = Keyboard.addListener("keyboardDidHide", () => setTyping(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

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
        <View style={[styles.brand, { paddingTop: Math.max(insets.top, 24) + 20 }]}>
          <Logo size={230} />
          <Txt weight="bold" size={36} color={colors.trangNga} align="center" leading={1.28} style={styles.name}>
            TicketBus
          </Txt>
          <Txt color={colors.trangNga} align="center" leading={1.45} style={styles.tagline}>
            Đi xe buýt bằng điện thoại, không cần tiền lẻ.
          </Txt>
        </View>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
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
          />
          <View style={styles.actions}>
            <Button label="Tiếp tục" onPress={onSubmit} loading={sending} />
            {onBrowseRoutes ? <Button label="Xem tuyến và giá" variant="outline" onPress={onBrowseRoutes} /> : null}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  content: { flexGrow: 1 },
  brand: { alignItems: "center", paddingHorizontal: 40, paddingBottom: 44 },
  name: { marginTop: 10 },
  tagline: { marginTop: 10 },
  sheet: {
    flexGrow: 1,
    paddingTop: 24,
    paddingHorizontal: 22,
    backgroundColor: FROSTED,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
  },
  actions: { flexGrow: 1, justifyContent: "flex-end", gap: 14, paddingTop: 32 },
});
