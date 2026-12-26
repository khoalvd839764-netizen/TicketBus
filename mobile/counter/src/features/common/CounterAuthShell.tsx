import React from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Logo, Txt } from "@ticketbus/ui-mobile";

export function CounterAuthShell({
  deviceLabel,
  children,
}: {
  deviceLabel: string;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <View
        style={[
          styles.left,
          { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24) },
        ]}
      >
        <Logo size={200} />
        <Txt weight="bold" size={32} color={colors.trangNga} align="center">
          TicketBus Quầy
        </Txt>
        <Txt size={15} color={colors.trangNga} style={styles.deviceLabel} align="center">
          {deviceLabel}
        </Txt>
      </View>
      <ScrollView
        style={styles.right}
        contentContainerStyle={[
          styles.rightContent,
          { paddingTop: Math.max(insets.top, 36), paddingBottom: Math.max(insets.bottom, 36) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, flexDirection: "row", backgroundColor: colors.xanhDongCo },
  left: {
    width: "40%",
    backgroundColor: colors.xanhDongCo,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    gap: 10,
  },
  deviceLabel: { opacity: 0.8 },
  right: {
    flex: 1,
    backgroundColor: colors.trangNga,
    borderTopLeftRadius: 36,
    borderBottomLeftRadius: 36,
  },
  rightContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 64,
    gap: 16,
  },
});
