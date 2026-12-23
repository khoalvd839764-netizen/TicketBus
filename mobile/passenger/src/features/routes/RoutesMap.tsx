import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { colors } from "@ticketbus/tokens";
import { buildMapHtml, type MapMarkerData, type MapPolylineData } from "../../logic/mapHtml";
import { LEAFLET_CSS, LEAFLET_JS } from "./leafletAssets";

export type MapMarker = MapMarkerData;
export type MapPolyline = MapPolylineData;

interface RoutesMapProps {
  markers: MapMarker[];
  polylines?: MapPolyline[];
  userLocation?: { lat: number; lng: number } | null;
  pickEnabled?: boolean;
  height?: number;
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
  height = 340,
  onSelectRoute,
  onPickPoint,
}: RoutesMapProps) {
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
    });
  }, [markers, polylines, userLocation, pickEnabled]);

  return (
    <View style={[styles.wrap, { height }]}>
      <WebView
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
            };
            if (msg.type === "select_route" && msg.routeId && onSelectRoute) {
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
  webview: { flex: 1, backgroundColor: colors.trangNga },
});
