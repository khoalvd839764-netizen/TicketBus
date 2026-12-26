import React from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { GlassPanel, Txt } from "@ticketbus/ui-mobile";

/** Số lượt chưa gửi trên mặt trống đồng (B6, F2). */
export function BigCount({ count, progress }: { count: number; progress: number }) {
  return (
    <GlassPanel drum style={styles.panel}>
      <Txt weight="number" size={130} color={colors.vangDong} align="center" maxFontSizeMultiplier={1}>
        {count}
      </Txt>
      <Txt weight="semibold" size={20} color={colors.trangNga} align="center">
        lượt chưa gửi
      </Txt>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
      </View>
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: 14, minHeight: 340, justifyContent: "flex-end", paddingHorizontal: 30, paddingVertical: 40, gap: 14 },
  track: { height: 8, borderRadius: 4, backgroundColor: "rgba(255,253,247,0.22)", overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.vangDong },
});
