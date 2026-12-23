import React from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt } from "@ticketbus/ui-mobile";
import { formatExitBanner, type ExitBannerState } from "../../lib/exitSignals";

/** Dải "N khách xuống · <trạm>"; không cần bấm, tự ẩn sau 8 giây. */
export function ExitSignalStrip({ banner, fallbackStopName }: { banner: ExitBannerState; fallbackStopName: string | null }) {
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Icon name="pin" size={18} color={colors.muc} />
      <Txt weight="bold" size={15} color={colors.muc} style={styles.flex} numberOfLines={2}>
        {formatExitBanner(banner, fallbackStopName)}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: colors.vangDong,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  flex: { flex: 1 },
});
