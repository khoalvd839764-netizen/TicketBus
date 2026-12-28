import React, { useRef } from "react";
import { Alert as Dialog, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Button, Txt } from "@ticketbus/ui-mobile";
import { useLayout } from "../features/common/layout";
import { Background, Header } from "../features/common/ui";
import { usePosApi } from "../lib/api";
import { directionName } from "../lib/stops";

/** B3: sơ đồ lộ trình, chỉnh trạm bằng tay. */
export default function StopsRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tablet } = useLayout();
  const { session, log, pickups, ref, loadRef, shift, moveStopBy } = usePosApi();
  const scroll = useRef<ScrollView>(null);
  const scrolled = useRef(false);
  const indexRef = useRef(0);

  if (!session) return null;
  const trip = log?.trip;
  if (!trip || !shift) return <Redirect href="/" />;
  // GPS có thể đổi trạm trong lúc hộp hỏi đang mở: tính độ lệch lúc bấm, không phải lúc mở hộp
  indexRef.current = trip.stopIndex;
  const stops = ref.data?.stops[trip.direction] ?? [];

  const jumpTo = (targetIndex: number, name: string) => {
    Dialog.alert(`Xe đang ở trạm ${name}?`, "Chỉnh lại vị trí hiện tại trên sơ đồ lộ trình.", [
      { text: "Hủy", style: "cancel" },
      { text: "Đúng, chuyển tới", onPress: () => moveStopBy(targetIndex - indexRef.current) },
    ]);
  };

  return (
    <View style={styles.screen}>
      <Background />
      <Header title={`Lộ trình ${directionName(trip.direction)}`} onBack={() => router.back()} />
      <View style={[styles.sheet, tablet && styles.sheetTablet]}>
        <ScrollView ref={scroll} contentContainerStyle={styles.list}>
          {!stops.length ? (
            <View style={styles.empty}>
              <Txt align="center" color={colors.chuPhu}>
                Chưa tải được danh sách trạm.
              </Txt>
              <Button label="Thử lại" loading={ref.status === "loading"} onPress={() => void loadRef(shift.assignment)} />
            </View>
          ) : null}
          {stops.map((s, i) => {
            const here = i === trip.stopIndex;
            const passed = i < trip.stopIndex;
            const waiting = passed ? 0 : (pickups.find((p) => p.stop.seq === s.seq)?.waiting ?? 0);
            return (
              <View
                key={s.seq}
                style={styles.row}
                onLayout={(e) => {
                  if (here && !scrolled.current) {
                    scrolled.current = true;
                    scroll.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - 130), animated: false });
                  }
                }}
              >
                <View style={styles.rail}>
                  <View style={[styles.line, i === 0 && styles.hidden, { backgroundColor: i <= trip.stopIndex ? colors.xanhXeBuyt : colors.duongKe }]} />
                  <View style={[styles.dot, passed && styles.dotPassed, here && styles.dotHere]} />
                  <View style={[styles.line, i === stops.length - 1 && styles.hidden, { backgroundColor: passed ? colors.xanhXeBuyt : colors.duongKe }]} />
                </View>
                <Pressable
                  style={[styles.item, here && styles.itemHere]}
                  disabled={here}
                  onPress={() => jumpTo(i, s.name)}
                  accessibilityRole={here ? undefined : "button"}
                  accessibilityLabel={here ? `${s.name}, đang ở đây` : `Chuyển tới trạm ${s.name}`}
                >
                  <Txt weight={here ? "bold" : "medium"} size={here ? 18 : 16} color={here ? colors.trangNga : passed ? colors.chuPhu : colors.muc} style={styles.flex}>
                    {s.name}
                  </Txt>
                  {waiting ? (
                    <Txt weight="semibold" size={14} color={here ? colors.vangDong : colors.xanhXeBuyt}>
                      {waiting} khách chờ
                    </Txt>
                  ) : null}
                  <Txt size={14} color={here ? colors.vangDong : colors.chuPhu}>
                    {here ? "Đang ở đây" : passed ? "Đã qua" : i === trip.stopIndex + 1 ? "Trạm kế" : ""}
                  </Txt>
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
        <View style={[styles.actions, { paddingBottom: insets.bottom + 16 }]}>
          <Button variant="outline" label="Lùi 1 trạm" style={styles.flex} disabled={trip.stopIndex <= 0} onPress={() => moveStopBy(-1)} />
          <Button label="Tới trạm kế" style={styles.flex} disabled={trip.stopIndex >= stops.length - 1} onPress={() => moveStopBy(1)} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  sheet: { flex: 1, backgroundColor: colors.trangNga, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: "hidden" },
  sheetTablet: { width: "100%", maxWidth: 720, alignSelf: "center" },
  list: { paddingHorizontal: 22, paddingVertical: 24 },
  empty: { gap: 16, paddingVertical: 40 },
  row: { flexDirection: "row", gap: 14, minHeight: 60 },
  rail: { width: 28, alignItems: "center" },
  line: { flex: 1, width: 4 },
  hidden: { opacity: 0 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: colors.chuPhu, backgroundColor: colors.trangNga },
  dotPassed: { borderColor: colors.xanhXeBuyt, backgroundColor: colors.xanhXeBuyt },
  dotHere: { width: 26, height: 26, borderRadius: 13, borderWidth: 5, borderColor: colors.xanhDongCo, backgroundColor: colors.vangDong },
  item: { flex: 1, flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, paddingHorizontal: 14, marginVertical: 6, borderRadius: 14 },
  itemHere: { backgroundColor: colors.xanhDongCo, paddingVertical: 8 },
  actions: { flexDirection: "row", gap: 10, paddingHorizontal: 22, paddingTop: 10 },
});
