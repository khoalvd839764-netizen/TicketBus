import React from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { GlassPanel, Icon, Txt } from "@ticketbus/ui-mobile";

/** Số lượt chưa gửi trên mặt trống đồng (B6, F2). */
export function BigCount({ count, progress }: { count: number; progress: number }) {
  const done = count === 0;
  return (
    <GlassPanel drum style={styles.panel}>
      {done ? (
        <View style={styles.doneMark}>
          <Icon name="check" size={56} color={colors.vangDong} />
        </View>
      ) : (
        <Txt weight="number" size={130} color={colors.vangDong} align="center" maxFontSizeMultiplier={1}>
          {count}
        </Txt>
      )}
      <Txt weight={done ? "bold" : "semibold"} size={done ? 28 : 20} color={colors.trangNga} align="center">
        {done ? "Đã gửi hết" : "lượt chưa gửi"}
      </Txt>
      {done ? null : (
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      )}
    </GlassPanel>
  );
}

const styles = StyleSheet.create({
  panel: { marginHorizontal: 14, minHeight: 340, justifyContent: "flex-end", paddingHorizontal: 30, paddingVertical: 40, gap: 14 },
  doneMark: {
    alignSelf: "center",
    width: 108,
    height: 108,
    borderRadius: 54,
    borderWidth: 3,
    borderColor: colors.vangDong,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  track: { height: 8, borderRadius: 4, backgroundColor: "rgba(255,253,247,0.22)", overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.vangDong },
});
