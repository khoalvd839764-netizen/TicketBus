import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert as Dialog, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "@ticketbus/tokens";
import { Icon, Txt } from "@ticketbus/ui-mobile";
import { DevTools } from "../features/common/DevTools";
import { goRoot, useBack, useLock } from "../features/common/ui";
import { EndTripSheet } from "../features/scan/EndTripSheet";
import { ResultView } from "../features/scan/ResultView";
import { Viewfinder } from "../features/scan/Viewfinder";
import { plannedTrips } from "../features/trip/schedule";
import { formatPosError, usePosApi } from "../lib/api";
import { createScanGate } from "../lib/codes";
import { createNfcReader } from "../lib/nfc";
import { formatTime } from "../lib/format";
import {
  createExitSignalFeed,
  EXIT_BANNER_MS,
  EXIT_POLL_MS,
  formatExitBanner,
  ingestExitSignals,
  type ExitBannerState,
} from "../lib/exitSignals";
import { methodName } from "../lib/outcome";
import { playExitSignal } from "../lib/sound";
import { directionName, stopView } from "../lib/stops";

const RESULT_MS = 1800;
const UNDO_MS = 5000;
const STOP_LOCK_MS = 2000;
/** offline-sync: hàng đợi quá 4 giờ thì cảnh báo. */
const QUEUE_WARN_MS = 4 * 3600_000;

/** B1, B2, B7, B8 (màn quét), C1–C5, E1 (kết quả), F1, F5 (kết thúc chuyến). */
export default function ScanRoute() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    api,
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
  const [exitBanner, setExitBanner] = useState<ExitBannerState | null>(null);
  const [ending, runEnd] = useLock();
  const exitFeedRef = useRef(createExitSignalFeed());
  const pendingBeepRef = useRef(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const flashRef = useRef(false);
  flashRef.current = !!flash;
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
    const t = setTimeout(() => setFlash(null), RESULT_MS);
    return () => clearTimeout(t);
  }, [flash, devFlags.holdResult]);

  useEffect(() => () => {
    clearTimeout(undoTimer.current);
    clearTimeout(exitTimerRef.current);
  }, []);

  // Phát âm báo xuống xe bị hoãn khi đang hiện kết quả quét
  useEffect(() => {
    if (!flash && pendingBeepRef.current) {
      pendingBeepRef.current = false;
      playExitSignal();
    }
  }, [flash]);

  // Mốc 4 (FE13): hỏi tín hiệu bấm xuống xe mỗi 3 giây khi có mạng, đang trong chuyến và tuyến bật APP
  const currentTripId = log?.trip?.id ?? null;
  const appExitEnabled = !!ref.data?.exitMethods.includes("APP");
  const nextStopName = stopView(ref.data?.stops[log?.trip?.direction ?? "OUT"] ?? [], log?.trip?.stopIndex ?? 0).next?.name ?? null;
  const nextStopRef = useRef<string | null>(nextStopName);
  nextStopRef.current = nextStopName;
  useEffect(() => {
    if (!focused || offline || !currentTripId || !appExitEnabled) return;
    let alive = true;
    const poll = async () => {
      try {
        const res = await api.listPosExitSignals(currentTripId);
        if (!alive) return;
        const now = Date.now();
        const out = ingestExitSignals(exitFeedRef.current, res.items, now, nextStopRef.current);
        exitFeedRef.current = out.state;
        setExitBanner(out.state.banner);
        if (out.state.banner) {
          clearTimeout(exitTimerRef.current);
          exitTimerRef.current = setTimeout(() => {
            if (!alive) return;
            const cur = exitFeedRef.current.banner;
            if (cur && Date.now() >= cur.expiresAt) {
              exitFeedRef.current = { ...exitFeedRef.current, banner: null };
              setExitBanner(null);
            }
          }, Math.max(200, out.state.banner.expiresAt - now + 50) || EXIT_BANNER_MS);
        }
        if (out.shouldBeep) {
          if (flashRef.current) pendingBeepRef.current = true;
          else playExitSignal();
        }
      } catch {
        // Lỗi mạng thì bỏ lần đó
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), EXIT_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [api, appExitEnabled, currentTripId, focused, offline]);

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

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.grow} scrollEnabled>
        <View style={[styles.top, { paddingTop: Math.max(insets.top, 12) }, offline && styles.topOffline]}>
          <View style={styles.titleRow}>
            <Pressable onPress={() => router.push("/menu")} hitSlop={10} style={styles.menu} accessibilityRole="button" accessibilityLabel="Menu ca">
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
                {offline ? "Offline" : "Online"}
              </Txt>
            </Pressable>
          </View>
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
              <Pressable style={styles.arrive} onPress={arrive} accessibilityRole="button">
                <Txt weight="bold" size={17} color={colors.xanhXeBuyt}>
                  Đã đến
                </Txt>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={[styles.content, { paddingBottom: insets.bottom + 12 }]}>
          {exitBanner ? (
            <View style={styles.exitSignalBar} accessibilityLiveRegion="polite">
              <Icon name="pin" size={18} color={colors.muc} />
              <Txt weight="bold" size={15} color={colors.muc} style={styles.flex} numberOfLines={2}>
                {formatExitBanner(exitBanner, view.next?.name ?? null)}
              </Txt>
            </View>
          ) : null}
          <Viewfinder active={focused && !endAsk} hint={devFlags.codeHint} onCode={onCode} />

          {slot ?? (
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
                    <Txt weight="bold" size={17} leading={1.25}>
                      {card.color === "RED" ? "Từ chối" : card.color === "YELLOW" ? "Đã quẹt" : card.pending ? "Đã ghi nhận" : "Hợp lệ"}
                    </Txt>
                    <Txt size={14} color={colors.chuPhu}>
                      {methodName[card.method]}, {formatTime(lastCard!.at)}
                    </Txt>
                  </View>
                  {canAddChildren ? (
                    <Pressable style={styles.child} onPress={addChildren} accessibilityRole="button">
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
          )}

          <View style={styles.counts}>
            <Txt size={14} color={colors.trangNga}>
              Chuyến này: {trip.count} lượt
            </Txt>
            <Txt weight={queue.pending ? "bold" : "regular"} size={14} color={queue.pending ? colors.vangDong : colors.trangNga}>
              Chờ gửi: {queue.pending}
            </Txt>
          </View>

          <View style={styles.tiles}>
            <Pressable style={styles.tile} onPress={() => router.push("/sell")} accessibilityRole="button">
              <Icon name="ticket" size={30} color={colors.xanhXeBuyt} />
              <Txt weight="semibold" size={17} align="center">
                Bán vé lẻ
              </Txt>
            </Pressable>
            <Pressable style={styles.tile} onPress={() => router.push("/manual")} accessibilityRole="button">
              <Icon name="hand" size={30} color={colors.xanhXeBuyt} />
              <Txt weight="semibold" size={17} align="center">
                Lượt thủ công
              </Txt>
            </Pressable>
          </View>
        </View>
      </ScrollView>

      {endAsk ? (
        <EndTripSheet
          direction={directionName(trip.direction)}
          count={trip.count}
          nextTrip={plan ? `Chuyến kế: ${formatTime(plan.at)}, ${directionName(plan.direction)}` : null}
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
  top: { backgroundColor: colors.xanhDongCo, paddingHorizontal: 18, paddingBottom: 10, gap: 8 },
  topOffline: { backgroundColor: colors.matMang },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 36 },
  menu: { width: 26 },
  pill: { minWidth: 80, minHeight: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  stopRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  stopName: { flexDirection: "row", alignItems: "center", gap: 10 },
  arrive: { minWidth: 108, minHeight: 52, borderRadius: 16, backgroundColor: colors.trangNga, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  content: { flex: 1, paddingHorizontal: 14, paddingTop: 12, gap: 12 },
  card: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, borderRadius: 18, backgroundColor: colors.trangNga, padding: 10, paddingLeft: 12 },
  warnCard: { backgroundColor: "#FDEEC8", paddingLeft: 16 },
  exitSignalBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: colors.vangDong,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  warnButton: { minHeight: 43, minWidth: 96, borderRadius: 14, backgroundColor: colors.xanhXeBuyt, alignItems: "center", justifyContent: "center", paddingHorizontal: 14 },
  mark: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  child: { minHeight: 44, borderRadius: 14, backgroundColor: colors.khoiNen, justifyContent: "center", paddingHorizontal: 18 },
  counts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", paddingHorizontal: 10 },
  tiles: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, minHeight: 112, borderRadius: 24, backgroundColor: colors.trangNga, alignItems: "center", justifyContent: "center", gap: 10, padding: 8 },
});
