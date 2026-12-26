import React, { useEffect } from "react";
import { BackHandler, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radii } from "@ticketbus/tokens";

/**
 * Tấm trượt đáy có nền tối. Không dùng Modal của React Native: Modal lấy kích thước cả màn hình,
 * nên khi app ở cửa sổ nổi thì tấm rơi ra ngoài cửa sổ. Đặt ngang hàng với SheetScreen.
 */
export function BottomPanel({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);
  return (
    <View style={styles.cover} accessibilityViewIsModal>
      <Pressable style={styles.dim} onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" />
      <View style={[styles.panel, { paddingBottom: insets.bottom + 16 }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFillObject, justifyContent: "flex-end", zIndex: 20 },
  dim: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(6,40,28,0.6)" },
  panel: {
    maxHeight: "70%",
    gap: 12,
    padding: 22,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
  },
});
