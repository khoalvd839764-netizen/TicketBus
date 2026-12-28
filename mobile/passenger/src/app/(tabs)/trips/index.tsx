import React, { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { colors, radii } from "@ticketbus/tokens";
import { Txt } from "@ticketbus/ui-mobile";
import { Backdrop, FROSTED, Header, TAB_BAR_SPACE } from "../../../features/common/ui";
import { TripList, WalletList } from "../../../features/history/lists";
import { usePassengerApi } from "../../../lib/api";

const SEGMENTS = [
  { key: "trips", label: "Chuyến đi" },
  { key: "wallet", label: "Ví" },
] as const;

/** L1 · Lịch sử: chuyến đi và ví. */
export default function TripsRoute() {
  const { session } = usePassengerApi();
  const [tab, setTab] = useState<(typeof SEGMENTS)[number]["key"]>("trips");
  if (!session) return null;
  const bottomSpace = TAB_BAR_SPACE;
  return (
    <View style={styles.screen}>
      <Backdrop />
      <Header title="Lịch sử" />
      <View style={styles.sheet}>
        <View style={styles.segments}>
          {SEGMENTS.map((s) => {
            const on = s.key === tab;
            return (
              <Pressable
                key={s.key}
                style={[styles.segment, on && styles.segmentOn]}
                onPress={() => setTab(s.key)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Txt weight={on ? "bold" : "medium"} size={15} color={on ? colors.vangDong : colors.chuPhu}>
                  {s.label}
                </Txt>
              </Pressable>
            );
          })}
        </View>
        {tab === "trips" ? <TripList bottomSpace={bottomSpace} /> : <WalletList bottomSpace={bottomSpace} />}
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
    paddingTop: 24,
  },
  segments: { flexDirection: "row", marginHorizontal: 22, marginBottom: 12, padding: 4, borderRadius: 16, backgroundColor: colors.khoiNen },
  segment: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  segmentOn: { backgroundColor: colors.xanhDongCo },
});
