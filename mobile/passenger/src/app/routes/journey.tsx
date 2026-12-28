import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, Pressable, StyleSheet, View, type ScrollView } from "react-native";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import type {
  JourneyLabel,
  JourneyNearestStop,
  JourneyOption,
  LatLngPoint,
  PlaceSearchItem,
} from "@ticketbus/api-client";
import { colors, radii } from "@ticketbus/tokens";
import { Button, RouteBadge, StatusBadge, TextInput, Txt } from "@ticketbus/ui-mobile";
import { Header, LoadingView, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { tourOf, WALK_LINE } from "../../features/routes/tour";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../features/routes/RoutesMap";
import { formatApiError, usePassengerApi } from "../../lib/api";
import { setGuidePlan } from "../../lib/guidePlan";
import { ensureLocationReady, measureFix } from "../../lib/location";
import { exitTitle, MeasureError } from "../../logic/exit";
import { createLatest, EMPTY_FIELD, formatDistance, pickInField, placeQuery, typeInField, type PickedPlace } from "../../logic/journey";

const LABEL_TEXT: Record<JourneyLabel, string> = {
  FASTEST: "Nhanh nhất",
  LEAST_WALK: "Ít đi bộ",
  CHEAPEST: "Rẻ nhất",
};

/** FE14 · Màn tìm địa điểm và gợi ý tuyến (F12). Chạy được cả khi chưa đăng nhập. */
export default function JourneyRoute() {
  const router = useRouter();
  const { api } = usePassengerApi();

  const [activeField, setActiveField] = useState<"origin" | "dest">("dest");
  const [originField, setOriginField] = useState(EMPTY_FIELD);
  const [destField, setDestField] = useState(EMPTY_FIELD);
  const origin = originField.picked;
  const dest = destField.picked;
  const [pickMode, setPickMode] = useState<"origin" | "dest" | null>(null);

  const [userLoc, setUserLoc] = useState<LatLngPoint | null>(null);
  /** Kết quả của lần tìm xong gần nhất, kèm từ khóa đã tìm. */
  const [found, setFound] = useState<{ q: string; items: PlaceSearchItem[] } | null>(null);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);

  const [options, setOptions] = useState<JourneyOption[] | null>(null);
  const [nearestStop, setNearestStop] = useState<JourneyNearestStop | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [locDenied, setLocDenied] = useState(false);
  const searches = useRef(createLatest()).current;
  const locates = useRef(createLatest()).current;

  // Rời màn thì bỏ mọi câu trả lời còn đang chờ
  useEffect(
    () => () => {
      searches.cancel();
      locates.cancel();
    },
    [searches, locates],
  );

  useEffect(() => {
    let alive = true;
    Location.getForegroundPermissionsAsync()
      .then((perm) => (perm.granted ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => {
        if (alive && pos?.coords) {
          setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const query = placeQuery(activeField === "origin" ? originField : destField);

  // Tìm địa điểm khi người dùng gõ >= 2 ký tự
  useEffect(() => {
    setPlacesError(null);
    if (!query) {
      setFound(null);
      setPlacesLoading(false);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      setPlacesLoading(true);
      api.searchPlaces({ q: query, near: userLoc, limit: 8 }).then(
        (res) => {
          if (!alive) return;
          setFound({ q: query, items: res.items });
          setIsOffline(false);
        },
        (e) => {
          if (!alive) return;
          const info = formatApiError(e);
          setIsOffline(info.isOffline);
          setPlacesError(info.message);
          setFound(null);
        },
      ).finally(() => {
        if (alive) setPlacesLoading(false);
      });
    }, 280);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, query, userLoc]);

  const runSearch = useCallback(
    (from: PickedPlace | null, to: PickedPlace | null) => {
      // Đổi điểm thì kết quả cũ và câu trả lời đang chờ đều bỏ
      const isLatest = searches.next();
      setJourneyError(null);
      setOptions(null);
      setNearestStop(null);
      setSelectedIdx(0);
      setJourneyLoading(!!from && !!to);
      if (!from || !to) return;
      api.searchJourneys({ from: from.point, to: to.point }).then(
        (res) => {
          if (!isLatest()) return;
          setOptions(res.options);
          setNearestStop(res.nearest_stop ?? null);
          setIsOffline(false);
          setJourneyLoading(false);
        },
        (e) => {
          if (!isLatest()) return;
          const info = formatApiError(e);
          setIsOffline(info.isOffline);
          setJourneyError(info.message);
          setJourneyLoading(false);
        },
      );
    },
    [api, searches],
  );

  useEffect(() => {
    runSearch(origin, dest);
  }, [origin, dest, runSearch]);

  /** Người dùng tự nhập điểm đi thì lượt đo vị trí đang chạy không được ghi đè. */
  const stopLocating = () => {
    locates.cancel();
    setLocating(false);
    setLocError(null);
    setLocDenied(false);
  };

  const setPlace = (field: "origin" | "dest", place: PickedPlace) => {
    if (field === "origin") {
      stopLocating();
      setOriginField(pickInField(place));
    } else {
      setDestField(pickInField(place));
    }
  };

  const selectPlace = (item: PlaceSearchItem) => {
    setPlace(activeField, { name: item.name, point: { lat: item.lat, lng: item.lng } });
    if (activeField === "origin") setActiveField("dest");
  };

  const useCurrentLocation = async () => {
    const isLatest = locates.next();
    setLocating(true);
    setLocError(null);
    setLocDenied(false);
    try {
      await ensureLocationReady();
      const fix = await measureFix();
      if (!isLatest()) return;
      const point = { lat: fix.lat, lng: fix.lng };
      setUserLoc(point);
      setOriginField(pickInField({ name: "Vị trí hiện tại", point }));
      setActiveField("dest");
    } catch (e) {
      if (!isLatest()) return;
      const denied = e instanceof MeasureError && e.problem === "PERMISSION_DENIED";
      setLocDenied(denied);
      const reason = e instanceof MeasureError ? exitTitle(e.problem) : "Chưa lấy được vị trí";
      setLocError(`${reason}. Bạn hãy tìm địa điểm hoặc chấm trên bản đồ.`);
    } finally {
      if (isLatest()) setLocating(false);
    }
  };

  const onMapPick = (point: LatLngPoint) => {
    if (!pickMode) return;
    setPlace(pickMode, { name: `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`, point });
    setPickMode(null);
  };

  const selected = options?.[selectedIdx] ?? null;

  const tour = useMemo(() => (selected ? tourOf(selected.legs) : undefined), [selected]);
  const [tourLeg, setTourLeg] = useState(-1);
  const scroll = useRef<ScrollView>(null);
  /** Chặng khách chạm để xem riêng; null = chạy cả lộ trình. */
  const [onlyLeg, setOnlyLeg] = useState<number | null>(null);
  useEffect(() => {
    setTourLeg(-1);
    setOnlyLeg(null);
  }, [selected]);

  const showLeg = (i: number) => {
    setOnlyLeg((v) => (v === i ? null : i));
    // Bản đồ nằm phía trên danh sách chặng
    scroll.current?.scrollTo({ y: 0, animated: true });
  };

  const startGuide = () => {
    if (!selected || !dest) return;
    setGuidePlan({ option: selected, destName: dest.name, dest: dest.point });
    router.push("/routes/guide");
  };

  const markers: MapMarker[] = useMemo(() => {
    const list: MapMarker[] = [];
    if (origin) list.push({ id: "origin", ref: "Đi", name: origin.name, lat: origin.point.lat, lng: origin.point.lng, kind: "ORIGIN" });
    if (dest) list.push({ id: "dest", ref: "Đến", name: dest.name, lat: dest.point.lat, lng: dest.point.lng, kind: "DEST" });
    if (selected) {
      selected.legs.forEach((leg, idx) => {
        if (leg.mode === "BUS") {
          list.push({
            id: `on-${idx}`,
            ref: leg.route.ref,
            name: `Lên tại ${leg.from_stop.name}`,
            lat: leg.from_stop.lat,
            lng: leg.from_stop.lng,
            kind: "STOP",
          });
          list.push({
            id: `off-${idx}`,
            ref: "Xuống",
            name: `Xuống tại ${leg.to_stop.name}`,
            lat: leg.to_stop.lat,
            lng: leg.to_stop.lng,
            kind: "STOP",
          });
        }
      });
    }
    return list;
  }, [origin, dest, selected]);

  const polylines: MapPolyline[] = useMemo(() => {
    if (!selected) return [];
    return selected.legs.map((leg, idx) => ({
      id: `leg-${idx}`,
      color: leg.mode === "BUS" ? colors.xanhXeBuyt : WALK_LINE,
      dashed: leg.mode === "WALK",
      points: leg.path,
    }));
  }, [selected]);

  return (
    <SheetScreen scrollRef={scroll} header={<Header title="Tìm đường đi" onBack={() => router.back()} />}>
      {/* SheetScreen đã cuộn sẵn; lồng thêm ScrollView chỉ tranh thao tác kéo với bản đồ */}
      <View style={styles.content}>
        <View style={styles.form}>
          <TextInput
            value={originField.text}
            onFocus={() => setActiveField("origin")}
            onChangeText={(t) => {
              setActiveField("origin");
              stopLocating();
              setOriginField((f) => typeInField(f, t));
            }}
            placeholder="Điểm đi (tìm tên hoặc chọn vị trí)"
          />
          <TextInput
            value={destField.text}
            onFocus={() => setActiveField("dest")}
            onChangeText={(t) => {
              setActiveField("dest");
              setDestField((f) => typeInField(f, t));
            }}
            placeholder="Điểm đến (ít nhất 2 ký tự)"
          />
          <View style={styles.chipRow}>
            <Button
              label={locating ? "Đang lấy vị trí…" : "Vị trí hiện tại"}
              compact
              variant="outline"
              disabled={locating}
              onPress={() => void useCurrentLocation()}
              style={styles.flex}
            />
            <Button
              label={pickMode === activeField ? "Đang chấm bản đồ…" : activeField === "origin" ? "Chấm điểm đi" : "Chấm điểm đến"}
              compact
              variant={pickMode ? "accent" : "outline"}
              onPress={() => setPickMode(pickMode ? null : activeField)}
              style={styles.flex}
            />
          </View>
          {locError ? (
            <View style={styles.form}>
              <Txt size={13} color={colors.tuChoi}>{locError}</Txt>
              {locDenied ? (
                <Button label="Mở cài đặt" compact variant="outline" onPress={() => void Linking.openSettings()} />
              ) : null}
            </View>
          ) : null}
        </View>

        {isOffline ? (
          <View style={styles.warnBox}>
            <Txt size={13} color={colors.muc}>
              Đang mất mạng. Kết nối lại để tìm địa điểm và gợi ý tuyến; bạn vẫn xem được tuyến đã lưu.
            </Txt>
          </View>
        ) : null}

        {placesLoading ? <Txt size={13} color={colors.chuPhu}>Đang tìm địa điểm…</Txt> : null}
        {placesError ? <Txt size={13} color={colors.tuChoi}>{placesError}</Txt> : null}
        {query && !placesLoading && found?.q === query && !found.items.length ? (
          <Txt size={13} color={colors.chuPhu}>
            Không tìm thấy địa điểm "{query}". Bạn hãy thử tên khác hoặc chấm điểm trên bản đồ.
          </Txt>
        ) : null}
        {query && found?.items.length ? (
          <View style={styles.card}>
            {found.items.map((p) => (
              <Pressable key={`${p.kind}-${p.id}`} style={styles.placeRow} onPress={() => selectPlace(p)} accessibilityRole="button">
                <View style={styles.flex}>
                  <Txt weight="semibold" size={15}>{p.name}</Txt>
                  {p.address ? <Txt size={12} color={colors.chuPhu}>{p.address}</Txt> : null}
                </View>
                <StatusBadge label={p.kind === "STOP" ? "Trạm" : "Nơi"} tone={p.kind === "STOP" ? "tot" : "trungTinh"} />
              </Pressable>
            ))}
          </View>
        ) : null}

        <View style={styles.mapWrap}>
          <RoutesMap
            markers={markers}
            polylines={polylines}
            tour={tour}
            playLeg={onlyLeg}
            onTourLeg={setTourLeg}
            userLocation={userLoc}
            pickEnabled={pickMode !== null}
            height={220}
            onPickPoint={onMapPick}
          />
          {pickMode ? (
            <Txt size={12} weight="semibold" color={colors.xanhXeBuyt}>
              Chạm lên bản đồ để chọn {pickMode === "origin" ? "điểm đi" : "điểm đến"}.
            </Txt>
          ) : null}
        </View>

        {journeyLoading ? <LoadingView message="Đang tìm tuyến phù hợp" slowMessage="Mạng đang chậm, vẫn đang tìm." /> : null}

        {journeyError ? (
          <View style={styles.card}>
            <Txt size={14} color={colors.tuChoi}>{journeyError}</Txt>
            <Button label="Thử lại" variant="outline" onPress={() => runSearch(origin, dest)} />
          </View>
        ) : null}

        {options && options.length === 0 ? (
          <View style={styles.card}>
            <Txt weight="bold" size={16}>Chưa có tuyến phù hợp</Txt>
            {nearestStop ? (
              <Txt size={14} color={colors.chuPhu}>
                Trạm gần nhất: {nearestStop.name} (cách {formatDistance(nearestStop.distance_m)}).
              </Txt>
            ) : (
              <Txt size={14} color={colors.chuPhu}>Không có trạm xe buýt trong bán kính đi bộ quanh điểm bạn chọn.</Txt>
            )}
          </View>
        ) : null}

        {options && options.length > 0 ? (
          <View style={styles.list}>
            <Txt weight="bold" size={17}>Phương án gợi ý (giá ước tính)</Txt>
            {options.map((opt, idx) => {
              const active = idx === selectedIdx;
              const busLegs = opt.legs.filter((l) => l.mode === "BUS");
              return (
                <Pressable
                  key={idx}
                  style={[styles.card, active && styles.cardActive]}
                  onPress={() => setSelectedIdx(idx)}
                  accessibilityRole="button"
                >
                  <View style={styles.rowBetween}>
                    <View style={styles.badgeRow}>
                      {busLegs.map((l, i) => (
                        <RouteBadge key={i} refCode={l.route.ref} />
                      ))}
                      {!busLegs.length ? <StatusBadge label="Đi bộ" tone="trungTinh" /> : null}
                    </View>
                    <Txt weight="number" size={16} color={colors.xanhXeBuyt}>
                      ~{formatMoney(opt.fare.expected)}
                    </Txt>
                  </View>
                  <View style={styles.badgeRow}>
                    {opt.labels.map((lb) => (
                      <StatusBadge key={lb} label={LABEL_TEXT[lb]} tone={lb === "FASTEST" ? "tot" : "cho"} />
                    ))}
                  </View>
                  <Txt size={13} color={colors.chuPhu}>
                    {opt.duration_min} phút · đi bộ {formatDistance(opt.walk_m)} · {opt.transfers === 0 ? "đi thẳng" : `${opt.transfers} lần chuyển`}
                  </Txt>
                  <Txt size={12} color={colors.chuPhu}>
                    Cần có khi lên: {formatMoney(opt.fare.min_balance)} · Ước tính sau khi xác nhận xuống: {formatMoney(opt.fare.expected)}
                  </Txt>
                </Pressable>
              );
            })}

            {selected ? (
              <View style={styles.card}>
                <Button label="Bắt đầu" onPress={startGuide} />
                <Txt size={13} color={colors.chuPhu}>Bật GPS và dẫn đường từng chặng: đi bộ theo phố tới trạm, báo xe đón, nhắc khi sắp xuống.</Txt>
                <Txt weight="bold" size={16}>Chi tiết chặng</Txt>
                <Txt size={13} color={colors.chuPhu}>Chạm một chặng để xem riêng chặng đó trên bản đồ, chạm lại để xem cả lộ trình.</Txt>
                {selected.legs.map((leg, i) =>
                  leg.mode === "WALK" ? (
                    <Pressable
                      key={i}
                      style={[styles.legRow, i === (onlyLeg ?? tourLeg) && styles.legOn]}
                      onPress={() => showLeg(i)}
                      accessibilityRole="button"
                      accessibilityHint="Xem riêng chặng này trên bản đồ"
                      accessibilityState={{ selected: onlyLeg === i }}
                    >
                      <Txt size={14}>Đi bộ {formatDistance(leg.distance_m)} (~{leg.duration_min} phút)</Txt>
                    </Pressable>
                  ) : (
                    <Pressable
                      key={i}
                      style={[styles.legRow, i === (onlyLeg ?? tourLeg) && styles.legOn]}
                      onPress={() => showLeg(i)}
                      accessibilityRole="button"
                      accessibilityHint="Xem riêng chặng này trên bản đồ"
                      accessibilityState={{ selected: onlyLeg === i }}
                    >
                      <Txt weight="bold" size={14}>
                        Tuyến {leg.route.ref} · {leg.stops_count} trạm (~{leg.duration_min} phút, chờ ~{leg.wait_min} phút)
                      </Txt>
                      <Txt size={13} color={colors.chuPhu}>
                        Lên: {leg.from_stop.name} → Xuống: {leg.to_stop.name}
                      </Txt>
                      <Txt size={13} color={leg.fare.free_transfer ? colors.hopLe : colors.chuPhu}>
                        {leg.fare.free_transfer
                          ? "Miễn phí chuyển tuyến (0đ ước tính)"
                          : `Cần có khi lên ${formatMoney(leg.fare.on_board)} · ước tính ${formatMoney(leg.fare.expected)}`}
                      </Txt>
                      <Button
                        compact
                        variant="outline"
                        label={`Xem đường tuyến ${leg.route.ref}`}
                        onPress={() =>
                          router.push({
                            pathname: "/routes/[routeId]",
                            params: {
                              routeId: leg.route.id,
                              direction: leg.direction,
                              from: String(leg.from_stop.seq),
                              to: String(leg.to_stop.seq),
                            },
                          })
                        }
                      />
                    </Pressable>
                  ),
                )}
                <Txt size={11} color={colors.chuPhu}>
                  Giá ước tính, chưa áp dụng ưu đãi tài khoản, vé kỳ và trần. Nguồn dữ liệu: Overture Maps và OpenStreetMap.
                </Txt>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    </SheetScreen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 32 },
  form: { gap: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  flex: { flex: 1 },
  mapWrap: { borderRadius: radii.input, overflow: "hidden", borderWidth: 1, borderColor: colors.duongKe, gap: 4 },
  card: {
    backgroundColor: colors.trangNga,
    borderRadius: radii.input,
    borderWidth: 1,
    borderColor: colors.duongKe,
    padding: 12,
    gap: 6,
  },
  cardActive: { borderColor: colors.xanhXeBuyt, borderWidth: 2 },
  warnBox: { backgroundColor: "#FDEEC8", borderRadius: radii.input, padding: 12 },
  placeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.duongKe,
  },
  list: { gap: 10 },
  rowBetween: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" },
  legOn: { borderLeftWidth: 4, borderLeftColor: colors.vangDong, paddingLeft: 10 },
  legRow: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.duongKe, gap: 2 },
});
