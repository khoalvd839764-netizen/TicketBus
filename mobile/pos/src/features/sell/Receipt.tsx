import React from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "../common/layout";
import { formatDate, formatTime, formatVnd } from "../../lib/format";

function Dash() {
  return <View style={styles.dash} />;
}

/** D4: biên lai hiện trên màn hình (chưa có máy in). */
export function Receipt({
  company,
  price,
  rows,
  receipt,
  at,
  onClose,
}: {
  company: string;
  price: number;
  rows: Array<[string, string]>;
  receipt: string;
  at: number;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { tablet } = useLayout();
  const all: Array<[string, string]> = [...rows, ["Giờ", formatTime(at)], ["Ngày", formatDate(at)], ["Số vé", receipt]];
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.center, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}
    >
      <Pressable
        style={[styles.paper, tablet && styles.paperTablet]}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityHint="Chạm để đóng biên lai"
      >
        <View style={styles.brand}>
          <Image source={require("../../../../../packages/ui-mobile/assets/logo-chinh.png")} style={styles.logo} />
          <View style={styles.shrink}>
            <Txt weight="bold" size={19}>
              TicketBus
            </Txt>
            <Txt size={12}>{company}</Txt>
          </View>
        </View>
        <Dash />
        <Txt weight="bold" align="center">
          VÉ XE BUÝT
        </Txt>
        <Txt weight="number" size={44} align="center">
          {formatVnd(price)}
        </Txt>
        <Txt weight="medium" size={13} align="center">
          Đã thanh toán tiền mặt
        </Txt>
        <Dash />
        {all.map(([label, value]) => (
          <View key={label} style={styles.row}>
            <Txt size={14}>{label}</Txt>
            <Txt weight="bold" size={14} align="right" style={styles.shrink}>
              {value}
            </Txt>
          </View>
        ))}
        <Dash />
        <Txt size={12} align="center" leading={1.45}>
          {"Có giá trị cho 1 lượt trên xe này.\nGiữ vé đến khi xuống xe.\nKhông hoàn tiền khi xuống sớm."}
        </Txt>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhDongCo },
  center: { flexGrow: 1, justifyContent: "center", paddingHorizontal: 32 },
  paper: { backgroundColor: "#FFFFFF", padding: 22, gap: 8 },
  paperTablet: { width: "100%", maxWidth: 520, alignSelf: "center" },
  brand: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  logo: { width: 48, height: 48 },
  shrink: { flexShrink: 1 },
  dash: { borderTopWidth: 1, borderStyle: "dashed", borderColor: colors.muc, marginVertical: 4 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
});
