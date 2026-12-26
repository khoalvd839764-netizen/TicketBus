import React from "react";
import { StyleSheet, View } from "react-native";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt } from "@ticketbus/ui-mobile";
import { formatPickup, pickupsAhead, type PickupStop } from "../../lib/pickups";
import type { StopItem } from "../../lib/stops";

/** Một dòng dưới tên trạm kế: khách đang chờ ở trạm phía trước. Không cần bấm, tự ẩn khi hết khách. */
export function PickupStrip({ pickups, stops, currentSeq }: { pickups: PickupStop[]; stops: StopItem[]; currentSeq: number | null }) {
  const text = formatPickup(pickupsAhead(pickups, stops, currentSeq));
  if (!text) return null;
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Icon name="hand" size={18} color={colors.muc} />
      <Txt weight="bold" size={15} color={colors.muc} style={styles.flex} numberOfLines={1}>
        {text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 34, borderRadius: 12, backgroundColor: colors.trangNga, paddingHorizontal: 12 },
  flex: { flex: 1 },
});
