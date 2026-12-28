import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert as Dialog, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { useLayout } from "../features/common/layout";
import { SosButton } from "../features/common/SosButton";
import { goRoot, useBack, useLock } from "../features/common/ui";
import { EndTripSheet } from "../features/scan/EndTripSheet";
import { ExitSignalStrip } from "../features/scan/ExitSignalStrip";
import { PickupStrip } from "../features/scan/PickupStrip";
import { ResultView } from "../features/scan/ResultView";
import { Viewfinder } from "../features/scan/Viewfinder";
import { plannedTrips } from "../features/trip/schedule";
import { formatPosError, usePosApi } from "../lib/api";
import { tripBreakdown } from "../lib/shiftLog";
import { createScanGate } from "../lib/codes";
import { createNfcReader } from "../lib/nfc";
import { formatTime } from "../lib/format";
import { methodName, reasonOf, resultDurationMs } from "../lib/outcome";
import { directionName, stopView } from "../lib/stops";

const UNDO_MS = 5000;
const STOP_LOCK_MS = 2000;
/** offline-sync: hàng đợi quá 4 giờ thì cảnh báo. */
const QUEUE_WARN_MS = 4 * 3600_000;

/** B1, B2, B7, B8 (màn quét), C1–C5, E1 (kết quả), F1, F5 (kết thúc chuyến). */
export default function ScanRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { wide } = useLayout();
  const {
    mode,
    session,
    shift,
    log,
    ref,
    loadRef,
    offline,
    queue,
    flash,
    setFlash,
    lastCard,
    exitBanner,
    pickups,
    devFlags,
    reverseWarn,
    setReverseWarn,
    endAsk,
    setEndAsk,
    scanText,
    tapCard,
    endTrip,
    moveStopBy,
  } = usePosApi();
  const [focused, setFocused] = useState(false);
  const [arrived, setArrived] = useState<string | null>(null);
  const [ending, runEnd] = useLock();
  const gate = useRef(createScanGate()).current;
  const scanning = useRef(false);
  const stopLock = useRef(0);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>();
  const blocked = useRef(false);
  blocked.current = !!flash || !!endAsk || !focused;

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );

  useEffect(() => {
    if (!flash || devFlags.holdResult) return;
    const t = setTimeout(() => setFlash(null), resultDurationMs(flash.outcome.color));
    return () => clearTimeout(t);
  }, [flash, devFlags.holdResult]);

  useEffect(() => () => clearTimeout(undoTimer.current), []);

  // Đầu đọc NFC (nếu có) chỉ nghe khi màn quét đang mở; chạy cùng đường với nút giả lập.
  const onCard = useRef<(uid: string) => void>(() => {});
  const listening = focused && !endAsk && !!session && !!log?.trip;
  useEffect(() => {
    if (!listening) return;
    const reader = createNfcReader();
    void reader.start((uid) => onCard.current(uid));
    return () => void reader.stop();
  }, [listening]);

  useBack(() => {
    if (flash) setFlash(null);
    else if (endAsk) setEndAsk(null);
    else return false; // màn gốc: Android thu app xuống, không lùi về mở ca
    return true;
  });

  if (!session) return null;
  if (!shift) return <Redirect href="/shift" />;
  const trip = log?.trip;
  if (!trip) return <Redirect href="/trip-start" />;

  const stops = ref.data?.stops[trip.direction] ?? [];
  const view = stopView(stops, trip.stopIndex);
  const plan = plannedTrips(mode, shift.assignment, ref.data)[log.trips];

  const read = (raw: string, job: () => Promise<void>) => {
    if (!gate(raw, Date.now(), blocked.current || scanning.current)) return;
    scanning.current = true;
    void job()
      .catch((err) => Dialog.alert("Chưa ghi được lượt", formatPosError(err)))
      .finally(() => {
        scanning.current = false;
      });
  };

  const onCode = (raw: string) => read(raw, () => scanText(raw));
  onCard.current = (uid) => read(`nfc:${uid}`, () => tapCard(uid));

  const arrive = () => {
    if (Date.now() < stopLock.current || !view.next) return;
    stopLock.current = Date.now() + STOP_LOCK_MS;
    moveStopBy(1);
    setArrived(view.next.name);
    clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setArrived(null), UNDO_MS);
  };

  const finishTrip = (incident: boolean) =>
    runEnd(async () => {
      const next = endAsk;
      try {
        await endTrip(incident);
        setEndAsk(null);
        goRoot(router, "/trip-start");
        if (next === "close") router.push("/close-shift");
      } catch (err) {
        Dialog.alert("Chưa kết thúc được chuyến", formatPosError(err));
      }
    });

  const card = lastCard?.outcome;
  const canAddChildren =
    card?.color === "GREEN" && !!card.eventId && (card.method === "QR" || card.method === "NFC");
  const addChildren = () => {
    setFlash(null);
    router.push({ pathname: "/child", params: { parent: card!.eventId! } });
  };
  const oldQueue = queue.oldestAt !== null && Date.now() - queue.oldestAt > QUEUE_WARN_MS;

  const banner = (text: string, action: string, onPress: () => void) => (
    <View style={[styles.card, styles.warnCard]}>
      <Txt weight="semibold" size={15} color="#B35208" style={styles.flex}>
        {text}
      </Txt>
      <Pressable style={styles.warnButton} onPress={onPress} accessibilityRole="button">
        <Txt weight="semibold" size={15} color={colors.trangNga}>
          {action}
        </Txt>
      </Pressable>
    </View>
  );

  const slot = arrived
    ? banner(`Đã tới ${arrived}`, "Hoàn tác", () => {
        moveStopBy(-1);
        setArrived(null);
      })
    : reverseWarn
      ? banner(`Xe đang chạy ${directionName(trip.direction === "OUT" ? "BACK" : "OUT")}.\nKết thúc chuyến?`, "Kết thúc", () => {
          setReverseWarn(false);
          setEndAsk("trip");
        })
      : ref.status === "error" && !ref.data
        ? banner("Chưa tải được trạm và giá vé.", "Thử lại", () => void loadRef(shift.assignment))
        : view.atLast
          ? banner("Đã tới trạm cuối. Kết thúc chuyến?", "Kết thúc", () => setEndAsk("trip"))
          : oldQueue
            ? banner("Có lượt chờ gửi quá 4 giờ. Đưa máy tới nơi có mạng.", "Xem", () => router.push("/sync"))
            : null;

  const titleRow = (
    <View style={styles.titleRow}>
      <Pressable onPress={() => router.push("/menu")} hitSlop={8} style={styles.menu} accessibilityRole="button" accessibilityLabel="Menu ca">
        <Icon name="menu" size={24} color={colors.trangNga} />
      </Pressable>
      <Txt weight="bold" size={18} color={colors.trangNga} style={styles.flex} numberOfLines={1}>
        {shift.assignment.route.ref}, {directionName(trip.direction)}
      </Txt>
      <Pressable
        onPress={() => router.push("/sync")}
        style={[styles.pill, { backgroundColor: offline ? colors.trangNga : colors.hopLe }]}
        accessibilityRole="button"
        accessibilityLabel={offline ? "Đang mất mạng" : "Đang có mạng"}
      >
        <Txt weight="semibold" size={14} color={offline ? colors.muc : colors.trangNga}>
          {offline ? "Mất mạng" : "Có mạng"}
        </Txt>
      </Pressable>
    </View>
  );

  const stopRow = (
    <View style={styles.stopRow}>
      <Pressable style={styles.flex} onPress={() => router.push("/stops")} accessibilityRole="button" accessibilityLabel="Sơ đồ lộ trình">
        <Txt size={14} color={colors.trangNga}>
          {!stops.length ? "Chưa có danh sách trạm" : view.atLast ? "Trạm cuối" : `Trạm kế, còn ${view.remaining} trạm`}
        </Txt>
        <View style={styles.stopName}>
          <Txt
            weight="number"
            size={((view.next ?? view.current)?.name.length ?? 0) > 12 ? 24 : 36}
            color={offline ? colors.trangNga : colors.vangDong}
            numberOfLines={2}
            style={styles.shrink}
            maxFontSizeMultiplier={1.2}
          >
            {(view.next ?? view.current)?.name ?? "—"}
          </Txt>
          <Icon name="chev" size={20} color={colors.vangDong} />
        </View>
      </Pressable>
      {view.next ? (
        <Pressable style={styles.arrive} onPress={arrive} accessibilityRole="button" accessibilityLabel="Đã đến trạm kế">
          <Txt weight="bold" size={17} color={colors.xanhXeBuyt}>
            Đã đến
          </Txt>
        </Pressable>
      ) : null}
    </View>
  );

  const countsView = (
    <View style={styles.counts}>
      <Txt size={14} color={colors.trangNga}>
        Chuyến này: {trip.count} lượt
      </Txt>
      <Txt weight={queue.pending ? "bold" : "regular"} size={14} color={queue.pending ? colors.vangDong : colors.trangNga}>
        Chờ gửi: {queue.pending}
      </Txt>
    </View>
  );

  const lastCardView = slot ?? (
    <View style={styles.card}>
      {card ? (
        <>
          <View
            style={[styles.mark, { backgroundColor: card.color === "GREEN" ? colors.hopLe : card.color === "RED" ? colors.tuChoi : colors.daQuet }]}
          >
            {card.color === "YELLOW" ? (
              <Txt weight="bold" size={20} color={colors.muc}>
                !
              </Txt>
            ) : (
              <Icon name={card.color === "GREEN" ? "check" : "x"} size={20} color={colors.trangNga} />
            )}
          </View>
          <View style={styles.flex}>
            <Txt weight="bold" size={17} leading={1.25} numberOfLines={2}>
              {card.color === "RED"
                ? reasonOf(card.code)[0]
                : card.color === "YELLOW"
                  ? "Đã quẹt"
                  : card.pending
                    ? "Đã ghi nhận"
                    : "Hợp lệ"}
            </Txt>
            <Txt size={14} color={colors.chuPhu}>
              {methodName[card.method]}, {formatTime(lastCard!.at)}
            </Txt>
          </View>
          {canAddChildren ? (
            <Pressable style={styles.child} onPress={addChildren} accessibilityRole="button" accessibilityLabel="Thêm trẻ em đi cùng">
              <Txt weight="semibold" size={15} color={colors.xanhXeBuyt}>
                + Trẻ em
              </Txt>
            </Pressable>
          ) : null}
        </>
      ) : (
        <Txt size={15} color={colors.chuPhu} style={styles.flex} align="center">
          {log?.trip?.count ? "Sẵn sàng quét lượt tiếp theo" : "Chưa có lượt nào trong chuyến này"}
        </Txt>
      )}
    </View>
  );

  const tilesView = (
    <View style={styles.tiles}>
      <Pressable style={styles.tile} onPress={() => router.push("/sell")} accessibilityRole="button" accessibilityLabel="Bán vé lẻ">
        <Icon name="ticket" size={30} color={colors.xanhXeBuyt} />
        <Txt weight="semibold" size={17} align="center">
          Bán vé lẻ
        </Txt>
      </Pressable>
      <Pressable style={styles.tile} onPress={() => router.push("/manual")} accessibilityRole="button" accessibilityLabel="Lượt thủ công">
        <Icon name="hand" size={30} color={colors.xanhXeBuyt} />
        <Txt weight="semibold" size={17} align="center">
          Lượt thủ công
        </Txt>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.screen}>
      {wide ? (
        <View style={styles.wideRoot}>
          <View
            style={[
              styles.wideCameraCol,
              {
                paddingTop: Math.max(insets.top, 12),
                paddingBottom: insets.bottom + 12,
                paddingLeft: Math.max(insets.left, 14),
              },
            ]}
          >
            <Viewfinder active={focused && !endAsk} hint={devFlags.codeHint} onCode={onCode} />
          </View>
          <ScrollView
            style={[styles.wideRightCol, offline && styles.topOffline]}
            contentContainerStyle={[
              styles.wideRightContent,
              {
                paddingTop: Math.max(insets.top, 12),
                paddingBottom: insets.bottom + 16,
                paddingRight: Math.max(insets.right, 16),
              },
            ]}
          >
            {titleRow}
            {stopRow}
            <PickupStrip pickups={pickups} currentSeq={view.current?.seq ?? null} stops={stops} />
            {exitBanner ? <ExitSignalStrip banner={exitBanner} fallbackStopName={view.next?.name ?? null} /> : null}
            {lastCardView}
            {countsView}
            {tilesView}
            <View style={styles.wideSosWrap}>
              <SosButton />
            </View>
          </ScrollView>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.grow} scrollEnabled>
          <View style={[styles.top, { paddingTop: Math.max(insets.top, 12) }, offline && styles.topOffline]}>
            {titleRow}
            <View style={styles.sosRow}>
              <View style={styles.phoneCounts}>
                <Txt size={14} color={colors.trangNga}>
                  Chuyến này: {trip.count} lượt
                </Txt>
                <Txt weight={queue.pending ? "bold" : "regular"} size={14} color={queue.pending ? colors.vangDong : colors.trangNga}>
                  Chờ gửi: {queue.pending}
                </Txt>
              </View>
              <SosButton />
            </View>
            {stopRow}
            <PickupStrip pickups={pickups} currentSeq={view.current?.seq ?? null} stops={stops} />
          </View>

          <View style={[styles.content, { paddingBottom: insets.bottom + 12 }]}>
            {exitBanner ? <ExitSignalStrip banner={exitBanner} fallbackStopName={view.next?.name ?? null} /> : null}
            <Viewfinder active={focused && !endAsk} hint={devFlags.codeHint} onCode={onCode} />
            {lastCardView}
            {tilesView}
          </View>
        </ScrollView>
      )}

      {endAsk ? (
        <EndTripSheet
          direction={directionName(trip.direction)}
          count={trip.count}
          breakdown={tripBreakdown(log)}
          nextTrip={plan ? `Chuyến kế: ${formatTime(plan.at)}, ${directionName(plan.direction)}` : null}
          closingShift={endAsk === "close"}
          busy={ending}
          onEnd={(incident) => void finishTrip(incident)}
          onCancel={() => setEndAsk(null)}
        />
      ) : null}
      {flash ? (
        <ResultView
          flash={flash}
          policy={ref.data?.policy ?? null}
          onClose={() => setFlash(null)}
          onAddChildren={canAddChildren && flash.outcome.eventId === card?.eventId ? addChildren : undefined}
          onSell={() => {
            setFlash(null);
            router.push("/sell");
          }}
        />
      ) : null}
      {flash || endAsk ? null : <DevTools scope="scan" />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.xanhXeBuyt },
  grow: { flexGrow: 1 },
  flex: { flex: 1 },
  shrink: { flexShrink: 1 },
  wideRoot: { flex: 1, flexDirection: "row" },
  wideCameraCol: { width: "58%", paddingRight: 10 },
  wideRightCol: { flex: 1, backgroundColor: colors.xanhDongCo },
  wideRightContent: { flexGrow: 1, paddingHorizontal: 16, gap: 12 },
  wideSosWrap: { marginTop: "auto", paddingTop: 24, alignItems: "flex-end" },
  top: { backgroundColor: colors.xanhDongCo, paddingHorizontal: 18, paddingBottom: 10, gap: 8 },
  topOffline: { backgroundColor: colors.matMang },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  menu: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginLeft: -10 },
  pill: { minWidth: 80, minHeight: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  sosRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  phoneCounts: { flex: 1, flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 2 },
  stopRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stopName: { flexDirection: "row", alignItems: "center", gap: 10 },
  arrive: { minWidth: 108, minHeight: 52, borderRadius: 16, backgroundColor: colors.trangNga, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  content: { flex: 1, paddingHorizontal: 14, paddingTop: 12, gap: 12 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, borderRadius: 18, backgroundColor: colors.trangNga, padding: 10, paddingLeft: 12 },
  warnCard: { backgroundColor: "#FDEEC8", paddingLeft: 16 },
  warnButton: { minHeight: 44, minWidth: 96, borderRadius: 14, backgroundColor: colors.xanhXeBuyt, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  mark: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  child: { minHeight: 44, borderRadius: 14, backgroundColor: colors.khoiNen, justifyContent: "center", paddingHorizontal: 18 },
  counts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: 4, gap: 8 },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, minHeight: 112, borderRadius: 24, backgroundColor: colors.trangNga, alignItems: "center", justifyContent: "center", gap: 10, padding: 8 },
});
