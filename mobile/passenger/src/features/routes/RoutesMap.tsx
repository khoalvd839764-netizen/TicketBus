import React, { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { colors } from "@ticketbus/tokens";
import { usePassengerApi } from "../../lib/api";
import { buildMapHtml, OSM_TILES, tileSources, type MapMarkerData, type MapPolylineData, type MapTourLeg } from "../../logic/mapHtml";
import { LEAFLET_CSS, LEAFLET_JS } from "./leafletAssets";

export type MapMarker = MapMarkerData;
export type MapPolyline = MapPolylineData;

/** Lần trước phải dùng nguồn dự phòng thì bản đồ sau thử nguồn đó trước, khỏi chờ lại. */
let preferBackup = false;

interface RoutesMapProps {
  markers: MapMarker[];
  polylines?: MapPolyline[];
  userLocation?: { lat: number; lng: number } | null;
  pickEnabled?: boolean;
  /** Hoạt ảnh người đi bộ, xe chạy theo từng chặng. */
  tour?: MapTourLeg[];
  /** null: chạy cả lộ trình; số: chỉ chặng đó. */
  playLeg?: number | null;
  /** Đứng chờ xe ở đầu chặng `playLeg` thay vì chạy. */
  waiting?: boolean;
  /** Vị trí GPS đang cập nhật; không dựng lại bản đồ mỗi lần đổi. */
  live?: { lat: number; lng: number; accuracy: number; onRoute?: boolean } | null;
  follow?: boolean;
  /** Đường theo phố của một chặng đi bộ; `ahead` là phần còn phải đi. */
  walk?: { leg: number; path: Array<[number, number]>; ahead?: Array<[number, number]> | null } | null;
  /** Khách tự kéo bản đồ. */
  onDrag?: () => void;
  onTourLeg?: (index: number) => void;
  /** Bỏ trống thì cao 340; "fill" thì chiếm hết chỗ của khung cha. */
  height?: number | "fill";
  /** Đệm trên khi canh khung đường tuyến để không bị ô tìm che. */
  padTop?: number;
  onSelectRoute?: (routeId: string) => void;
  onPickPoint?: (point: { lat: number; lng: number }) => void;
}

/**
 * Bản đồ tuyến xe buýt & tìm đường (M1, M4, FE14) chạy trong WebView.
 * Đóng gói sẵn Leaflet, thoát ký tự dữ liệu ngoài trước khi đưa vào HTML.
 */
export function RoutesMap({
  markers,
  polylines = [],
  userLocation,
  pickEnabled = false,
  tour,
  playLeg = null,
  waiting = false,
  live,
  follow = false,
  walk,
  onDrag,
  onTourLeg,
  height = 340,
  padTop,
  onSelectRoute,
  onPickPoint,
}: RoutesMapProps) {
  const { api } = usePassengerApi();
  const web = useRef<WebView>(null);
  /** Số lần bản đồ báo đã dựng xong. Đếm chứ không dùng cờ: đổi lộ trình là dựng lại, phải ra lệnh chạy lại. */
  const [ready, setReady] = useState(0);
  const html = useMemo(() => {
    const centerLat = userLocation?.lat ?? markers[0]?.lat ?? polylines[0]?.points[0]?.[0] ?? 10.7725;
    const centerLng = userLocation?.lng ?? markers[0]?.lng ?? polylines[0]?.points[0]?.[1] ?? 106.698;
    return buildMapHtml({
      center: [centerLat, centerLng],
      user: userLocation ? [userLocation.lat, userLocation.lng] : null,
      markers,
      polylines,
      leafletCss: LEAFLET_CSS,
      leafletJs: LEAFLET_JS,
      pickEnabled,
      tour,
      tiles: tileSources(api.baseUrl, preferBackup),
      padTop,
    });
  }, [markers, polylines, userLocation, pickEnabled, tour, api, padTop]);

  useEffect(() => {
    if (ready) web.current?.injectJavaScript(`window.tbPlay && window.tbPlay(${playLeg}, ${waiting}); true;`);
  }, [ready, playLeg, waiting]);

  useEffect(() => {
    if (ready && live) {
      web.current?.injectJavaScript(`window.tbUser && window.tbUser(${live.lat}, ${live.lng}, ${live.accuracy}, ${follow}, ${!!live.onRoute}); true;`);
    }
  }, [ready, live, follow]);

  const walkLeg = walk?.leg;
  const walkPath = walk?.path;
  const walkAhead = walk?.ahead;
  useEffect(() => {
    if (ready && walkPath) web.current?.injectJavaScript(`window.tbPath && window.tbPath(${walkLeg}, ${JSON.stringify(walkPath)}, true); true;`);
  }, [ready, walkLeg, walkPath]);
  useEffect(() => {
    if (ready && walkAhead) web.current?.injectJavaScript(`window.tbPath && window.tbPath(${walkLeg}, ${JSON.stringify(walkAhead)}, false); true;`);
  }, [ready, walkLeg, walkAhead]);

  return (
    <View style={[styles.wrap, height === "fill" ? styles.fill : { height }]}>
      <WebView
        ref={web}
        originWhitelist={["*"]}
        source={{ html }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        // Màn cha cuộn được: giữ thao tác kéo, phóng to cho bản đồ
        nestedScrollEnabled
        onMessage={(ev) => {
          try {
            const msg = JSON.parse(ev.nativeEvent.data) as {
              type?: string;
              routeId?: string;
              lat?: number;
              lng?: number;
              index?: number;
              url?: string;
            };
            if (msg.type === "tour_ready") setReady((n) => n + 1);
            else if (msg.type === "tiles_ok") preferBackup = msg.url !== OSM_TILES;
            else if (msg.type === "map_drag") onDrag?.();
            else if (msg.type === "tour_leg" && typeof msg.index === "number") onTourLeg?.(msg.index);
            else if (msg.type === "select_route" && msg.routeId && onSelectRoute) {
              onSelectRoute(msg.routeId);
            } else if (
              msg.type === "pick_point" &&
              typeof msg.lat === "number" &&
              typeof msg.lng === "number" &&
              onPickPoint
            ) {
              onPickPoint({ lat: msg.lat, lng: msg.lng });
            }
          } catch {
            // Bỏ qua thông điệp không hợp lệ
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%", backgroundColor: colors.trangNga },
  fill: { flex: 1 },
  webview: { flex: 1, backgroundColor: colors.trangNga },
});
