import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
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
import { Header, SheetScreen } from "../../features/common/ui";
import { formatMoney } from "../../features/home/money";
import { RoutesMap, type MapMarker, type MapPolyline } from "../../features/routes/RoutesMap";
import { formatApiError, usePassengerApi } from "../../lib/api";

const LABEL_TEXT: Record<JourneyLabel, string> = {
  FASTEST: "Nhanh nhất",
  LEAST_WALK: "Ít đi bộ",
  CHEAPEST: "Rẻ nhất",
};

interface PickedPlace {
  name: string;
  point: LatLngPoint;
}

/** FE14 · Màn tìm địa điểm và gợi ý tuyến (F12). Chạy được cả khi chưa đăng nhập. */
export default function JourneyRoute() {
  const router = useRouter();
  const { api } = usePassengerApi();

  const [activeField, setActiveField] = useState<"origin" | "dest">("dest");
  const [originText, setOriginText] = useState("");
  const [destText, setDestText] = useState("");
  const [origin, setOrigin] = useState<PickedPlace | null>(null);
  const [dest, setDest] = useState<PickedPlace | null>(null);
  const [pickMode, setPickMode] = useState<"origin" | "dest" | null>(null);

  const [userLoc, setUserLoc] = useState<LatLngPoint | null>(null);
  const [places, setPlaces] = useState<PlaceSearchItem[]>([]);
  const [placesLoading, setPlacesLoading] = useState(false);
  const [placesError, setPlacesError] = useState<string | null>(null);

  const [options, setOptions] = useState<JourneyOption[] | null>(null);
  const [nearestStop, setNearestStop] = useState<JourneyNearestStop | null>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [journeyLoading, setJourneyLoading] = useState(false);
  const [journeyError, setJourneyError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then((perm) => (perm.granted ? Location.getLastKnownPositionAsync() : null))
      .then((pos) => {
        if (pos?.coords) {
          setUserLoc({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        }
      })
      .catch(() => {});
  }, []);

  const currentQuery = (activeField === "origin" ? originText : destText).trim();

  // Tự động tìm địa điểm khi gõ >= 2 ký tự
  useEffect(() => {
    if (currentQuery.length < 2) {
      setPlaces([]);
      setPlacesError(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      setPlacesLoading(true);
      setPlacesError(null);
      api.searchPlaces({ q: currentQuery, near: userLoc, limit: 8 }).then(
        (res) => {
          if (!alive) return;
          setPlaces(res.items);
          setIsOffline(false);
        },
        (e) => {
          if (!alive) return;
          const info = formatApiError(e);
          setIsOffline(info.isOffline);
          setPlacesError(info.message);
          setPlaces([]);
        },
      ).finally(() => {
        if (alive) setPlacesLoading(false);
      });
    }, 280);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [api, currentQuery, userLoc]);

  const runSearch = useCallback(
    (from: PickedPlace | null, to: PickedPlace | null) => {
      if (!from || !to) return;
      setJourneyLoading(true);
      setJourneyError(null);
      setOptions(null);
      setNearestStop(null);
      setSelectedIdx(0);
      api.searchJourneys({ from: from.point, to: to.point }).then(
        (res) => {
          setOptions(res.options);
          setNearestStop(res.nearest_stop ?? null);
          setIsOffline(false);
        },
        (e) => {
          const info = formatApiError(e);
          setIsOffline(info.isOffline);
          setJourneyError(info.message);
        },
      ).finally(() => setJourneyLoading(false));
    },
    [api],
  );

  useEffect(() => {
    if (origin && dest) {
      runSearch(origin, dest);
    }
  }, [origin, dest, runSearch]);

  const selectPlace = (item: PlaceSearchItem) => {
    const picked: PickedPlace = { name: item.name, point: { lat: item.lat, lng: item.lng } };
    if (activeField === "origin") {
      setOrigin(picked);
      setOriginText(item.name);
      setActiveField("dest");
    } else {
      setDest(picked);
      setDestText(item.name);
    }
    setPlaces([]);
  };

  const useCurrentLocation = async () => {
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setJourneyError("Chưa cấp quyền vị trí. Bạn hãy tìm địa điểm hoặc chấm trên bản đồ.");
        return;
      }
      const pos = await Location.getCurrentPositionAsync({});
      const pt = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setUserLoc(pt);
      setOrigin({ name: "Vị trí hiện tại", point: pt });
      setOriginText("Vị trí hiện tại");
      setActiveField("dest");
    } catch {
      setJourneyError("Không lấy được vị trí hiện tại. Bạn hãy tự chọn điểm đi.");
    }
  };

  const onMapPick = (pt: LatLngPoint) => {
    if (!pickMode) return;
    const label = `${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`;
    if (pickMode === "origin") {
      setOrigin({ name: label, point: pt });
      setOriginText(label);
    } else {
      setDest({ name: label, point: pt });
      setDestText(label);
    }
    setPickMode(null);
  };

  const selected = options?.[selectedIdx] ?? null;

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
      color: leg.mode === "BUS" ? colors.xanhXeBuyt : colors.vangDong,
      dashed: leg.mode === "WALK",
      points: leg.path,
    }));
  }, [selected]);

  return (
    <SheetScreen header={<Header title="Tìm đường đi" onBack={() => router.back()} />}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.form}>
          <TextInput
            value={originText}
            onFocus={() => setActiveField("origin")}
            onChangeText={(t) => {
              setActiveField("origin");
              setOriginText(t);
              if (!t.trim()) setOrigin(null);
            }}
            placeholder="Điểm đi (tìm tên hoặc chọn vị trí)"
          />
          <TextInput
            value={destText}
            onFocus={() => setActiveField("dest")}
            onChangeText={(t) => {
              setActiveField("dest");
              setDestText(t);
              if (!t.trim()) setDest(null);
            }}
            placeholder="Điểm đến (ít nhất 2 ký tự)"
          />
          <View style={styles.chipRow}>
            <Button label="Vị trí hiện tại" compact variant="outline" onPress={() => void useCurrentLocation()} style={styles.flex} />
            <Button
              label={pickMode === activeField ? "Đang chấm bản đồ…" : activeField === "origin" ? "Chấm điểm đi" : "Chấm điểm đến"}
              compact
              variant={pickMode ? "accent" : "outline"}
              onPress={() => setPickMode(pickMode ? null : activeField)}
              style={styles.flex}
            />
          </View>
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
        {places.length > 0 ? (
          <View style={styles.card}>
            {places.map((p) => (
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

        {journeyLoading ? <Txt size={14} color={colors.chuPhu}>Đang tìm phương án…</Txt> : null}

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
                Trạm gần nhất: {nearestStop.name} (cách {nearestStop.distance_m} m).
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
                    {opt.duration_min} phút · đi bộ {opt.walk_m} m · {opt.transfers === 0 ? "đi thẳng" : `${opt.transfers} lần chuyển`}
                  </Txt>
                  <Txt size={12} color={colors.chuPhu}>
                    Cần có khi lên: {formatMoney(opt.fare.min_balance)} · Ước tính sau khi xác nhận xuống: {formatMoney(opt.fare.expected)}
                  </Txt>
                </Pressable>
              );
            })}

            {selected ? (
              <View style={styles.card}>
                <Txt weight="bold" size={16}>Chi tiết chặng</Txt>
                {selected.legs.map((leg, i) =>
                  leg.mode === "WALK" ? (
                    <View key={i} style={styles.legRow}>
                      <Txt size={14}>Đi bộ {leg.distance_m} m (~{leg.duration_min} phút)</Txt>
                    </View>
                  ) : (
                    <View key={i} style={styles.legRow}>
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
                    </View>
                  ),
                )}
                <Txt size={11} color={colors.chuPhu}>
                  Giá ước tính, chưa áp dụng ưu đãi tài khoản, vé kỳ và trần. Nguồn dữ liệu: Overture Maps và OpenStreetMap.
                </Txt>
              </View>
            ) : null}
          </View>
        ) : null}
      </ScrollView>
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
  legRow: { paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.duongKe, gap: 2 },
});
