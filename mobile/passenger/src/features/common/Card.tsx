import React from "react";
import { StyleSheet, View } from "react-native";
import { colors, radii } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";

/** Khối thông tin có tiêu đề trên tấm ngà. */
export function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.card}>
      <Txt weight="bold" size={17} color={colors.xanhXeBuyt}>
        {title}
      </Txt>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 4, borderRadius: radii.button, borderWidth: 1, borderColor: colors.duongKe },
});
