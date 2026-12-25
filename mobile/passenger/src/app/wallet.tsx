import React from "react";
import { StyleSheet, View } from "react-native";
import { SystemBars } from "react-native-edge-to-edge";
import { useRouter } from "expo-router";
import { colors, radii } from "@ticketbus/tokens";
import { Backdrop, Header, FROSTED } from "../features/common/ui";
import { WalletList } from "../features/history/lists";
import { usePassengerApi } from "../lib/api";

/** K4 · Lịch sử ví. */
export default function WalletRoute() {
  const router = useRouter();
  const { session } = usePassengerApi();
  if (!session) return null;
  return (
    <View style={styles.screen}>
      <Backdrop />
      <SystemBars style={{ statusBar: "light", navigationBar: "dark" }} />
      <Header title="Lịch sử ví" onBack={() => router.back()} />
      <View style={styles.sheet}>
        <WalletList />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  sheet: {
    flex: 1,
    overflow: "hidden",
    backgroundColor: FROSTED,
    borderTopLeftRadius: radii.sheet,
    borderTopRightRadius: radii.sheet,
    paddingTop: 8,
  },
});
