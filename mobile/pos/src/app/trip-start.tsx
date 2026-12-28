import React, { useState } from "react";
import { Alert as Dialog, Pressable, StyleSheet, View } from "react-native";
import { Redirect, useRouter } from "expo-router";
import type { Direction } from "@ticketbus/api-client";
import { colors } from "@ticketbus/tokens";
import { Button, GlassPanel, Icon, StatusBadge, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { useLayout } from "../features/common/layout";
import { Shell, TextLink, useLock } from "../features/common/ui";
import { SosButton } from "../features/common/SosButton";
import { lateMinutes, plannedTrips } from "../features/trip/schedule";
import { formatPosError, usePosApi } from "../lib/api";
import { formatTime } from "../lib/format";
import { directionName } from "../lib/stops";

function DirectionCard({
  direction,
  selected,
  ends,
  onPress,
}: {
  direction: Direction;
  selected: boolean;
  ends: [string, string];
  onPress: () => void;
}) {
  const color = selected ? colors.vangDong : colors.trangNga;
  const body = (
    <>
      <View style={styles.titleRow}>
        <Txt weight="bold" size={28} color={color} style={styles.flex}>
          {direction === "OUT" ? "Chiều đi" : "Chiều về"}
        </Txt>
        {selected ? (
          <View style={styles.tick}>
            <Icon name="check" size={20} color={colors.muc} />
          </View>
        ) : null}
      </View>
      <View style={styles.line}>
        <View style={[styles.dot, { backgroundColor: color }]} />
        <View style={[styles.bar, { backgroundColor: color }]} />
        <View style={[styles.dot, { backgroundColor: color }]} />
      </View>
      <View style={styles.ends}>
        {ends.map((name, i) => (
          <Txt key={i} size={15} color={colors.trangNga} style={[styles.flex, i === 1 && styles.right]} numberOfLines={3}>
            {name}
          </Txt>
        ))}
      </View>
    </>
  );
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }}>
      {selected ? (
        <GlassPanel style={styles.card}>{body}</GlassPanel>
      ) : (
        <View style={[styles.card, styles.cardOff]}>{body}</View>
      )}
    </Pressable>
  );
}

/** A3: chọn chiều và bắt đầu chuyến. */
export default function TripStartRoute() {
  const router = useRouter();
  const { mode, session, shift, log, ref, startTrip, setEndAsk } = usePosApi();
  const { wide } = useLayout();
  const [chosen, setChosen] = useState<Direction | null>(null);
  const [busy, run] = useLock();

  if (!session) return null;
  if (!shift) return <Redirect href="/shift" />;
  if (log?.trip) return <Redirect href="/scan" />;

  const plan = plannedTrips(mode, shift.assignment, ref.data);
  const nextPlan = plan[log?.trips ?? 0] ?? null;
  const direction = chosen ?? nextPlan?.direction ?? "OUT";
  const late = nextPlan ? lateMinutes(nextPlan.at) : 0;
  const ends = (d: Direction): [string, string] => {
    const stops = ref.data?.stops[d] ?? [];
    return [stops[0]?.name ?? "Bến đầu", stops[stops.length - 1]?.name ?? "Bến cuối"];
  };
  const start = () =>
    run(async () => {
      try {
        await startTrip(direction);
        router.replace("/scan");
      } catch (err) {
        Dialog.alert("Chưa bắt đầu được chuyến", formatPosError(err));
      }
    });

  const lateBadge = late ? <StatusBadge tone="cho" label={`Đang trễ ${late} phút`} /> : null;
  const aside = wide ? (
    <GlassPanel drum style={styles.board}>
      <Txt size={15} color={colors.trangNga}>
        Tuyến {shift.assignment.route.ref}, xe {shift.assignment.vehicle_plate}
      </Txt>
      <Txt weight="number" size={nextPlan ? 76 : 34} color={colors.vangDong} maxFontSizeMultiplier={1.1}>
        {nextPlan ? formatTime(nextPlan.at) : "Chưa có lịch chạy"}
      </Txt>
      {nextPlan ? (
        <Txt weight="bold" size={17} color={colors.trangNga}>
          Chuyến kế, {directionName(nextPlan.direction)}
        </Txt>
      ) : null}
      {lateBadge}
    </GlassPanel>
  ) : (
    <View style={styles.next}>
      <Txt weight="semibold" size={18} color={colors.trangNga}>
        {nextPlan ? `Chuyến kế: ${formatTime(nextPlan.at)}, ${directionName(nextPlan.direction)}` : "Chưa có lịch chạy"}
      </Txt>
      {lateBadge}
    </View>
  );

  return (
    <View style={styles.flex}>
      <Shell
        title="Bắt đầu chuyến"
        aside={aside}
        right={
          <View style={styles.headerActions}>
            <SosButton />
            <TextLink
              label="Kết ca"
              color={colors.vangDong}
              onPress={() => {
                setEndAsk(null);
                router.push("/close-shift");
              }}
            />
          </View>
        }
        footer={
          <>
            <Button variant="onDark" label="Xem lịch trình chuyến" onPress={() => router.push("/schedule")} />
            <Button variant="accent" label={`Bắt đầu chuyến ${direction === "OUT" ? "đi" : "về"}`} loading={busy} onPress={() => void start()} />
          </>
        }
      >
        <View style={styles.cards}>
          <DirectionCard direction="OUT" selected={direction === "OUT"} ends={ends("OUT")} onPress={() => setChosen("OUT")} />
          <DirectionCard direction="BACK" selected={direction === "BACK"} ends={ends("BACK")} onPress={() => setChosen("BACK")} />
          {nextPlan && nextPlan.direction !== direction ? (
            <Txt weight="semibold" size={14} color={colors.vangDong} align="center" style={styles.mismatch}>
              Lịch chuyến này là {directionName(nextPlan.direction)}.
            </Txt>
          ) : null}
        </View>
      </Shell>
      <DevTools scope="shift" />
    </View>
  );
}

const styles = StyleSheet.create({
  headerActions: { flexDirection: "row", alignItems: "center", gap: 14 },
  flex: { flex: 1 },
  right: { textAlign: "right" },
  board: { marginHorizontal: 14, paddingHorizontal: 30, paddingVertical: 28, gap: 6, minHeight: 300, justifyContent: "flex-end", alignItems: "flex-start" },
  next: { paddingHorizontal: 22, gap: 10, paddingBottom: 18 },
  cards: { paddingHorizontal: 14, gap: 16, paddingBottom: 8 },
  mismatch: { paddingHorizontal: 8 },
  card: { paddingHorizontal: 30, paddingVertical: 24, gap: 14 },
  cardOff: { borderRadius: 52, borderWidth: 1.5, borderColor: "rgba(255,253,247,0.3)", backgroundColor: "rgba(6,40,28,0.35)" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tick: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.vangDong, alignItems: "center", justifyContent: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  bar: { flex: 1, height: 4, borderRadius: 2 },
  ends: { flexDirection: "row", gap: 12 },
});
