import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { colors } from "@ticketbus/tokens";

export interface MapMarker {
  id: string;
  ref: string;
  name: string;
  lat: number;
  lng: number;
}

interface RoutesMapProps {
  markers: MapMarker[];
  userLocation?: { lat: number; lng: number } | null;
  onSelectRoute?: (routeId: string) => void;
}

/**
 * Bản đồ tuyến xe buýt (M1, M4) chạy trong WebView.
 * Tự vẽ nền lưới + điểm dừng tuyến ngay cả khi mất mạng; khi có mạng tải thêm nền OSM.
 */
export function RoutesMap({ markers, userLocation, onSelectRoute }: RoutesMapProps) {
  const html = useMemo(() => {
    const centerLat = userLocation?.lat ?? markers[0]?.lat ?? 10.7725;
    const centerLng = userLocation?.lng ?? markers[0]?.lng ?? 106.698;
    const payload = JSON.stringify({
      center: [centerLat, centerLng],
      user: userLocation ? [userLocation.lat, userLocation.lng] : null,
      markers,
    });
    return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#DCF3E3;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
  .grid{position:absolute;inset:0;background-image:linear-gradient(to right,rgba(7,91,60,.08) 1px,transparent 1px),linear-gradient(to bottom,rgba(7,91,60,.08) 1px,transparent 1px);background-size:36px 36px}
  .pin{background:#06281C;color:#E9B44C;font-weight:800;font-size:15px;padding:4px 10px;border-radius:8px;border:1.5px solid #E9B44C;box-shadow:0 2px 6px rgba(0,0,0,.22);white-space:nowrap;cursor:pointer;transform:translate(-50%,-50%)}
  .user-dot{width:14px;height:14px;border-radius:7px;background:#075B3C;border:3px solid #FFFDF7;box-shadow:0 0 0 4px rgba(7,91,60,.25)}
  .attr{position:fixed;right:8px;bottom:8px;font-size:10px;color:#4D5F55;background:rgba(255,253,247,.82);padding:2px 6px;border-radius:6px;z-index:900}
  .fallback{position:absolute;inset:0;z-index:1}
</style>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
</head>
<body>
<div id="map"><div class="grid"></div><div id="fallback" class="fallback"></div></div>
<div class="attr">© OpenStreetMap contributors</div>
<script>
const DATA = ${payload};
function notify(id){
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify({type:"select_route",routeId:id}));
}
function renderFallback(){
  const box = document.getElementById("fallback");
  box.innerHTML = "";
  const w = window.innerWidth || 360, h = window.innerHeight || 340;
  const pts = DATA.markers;
  if (!pts.length) return;
  const lats = pts.map(p=>p.lat), lngs = pts.map(p=>p.lng);
  const minLat = Math.min(...lats) - 0.008, maxLat = Math.max(...lats) + 0.008;
  const minLng = Math.min(...lngs) - 0.008, maxLng = Math.max(...lngs) + 0.008;
  pts.forEach((m, idx) => {
    const x = maxLng === minLng ? w * (0.25 + (idx % 3) * 0.25) : ((m.lng - minLng) / (maxLng - minLng)) * (w - 88) + 44;
    const y = maxLat === minLat ? h * (0.35 + (idx % 3) * 0.2) : (1 - (m.lat - minLat) / (maxLat - minLat)) * (h - 140) + 90;
    const el = document.createElement("button");
    el.className = "pin";
    el.style.position = "absolute";
    el.style.left = Math.round(x) + "px";
    el.style.top = Math.round(y) + "px";
    el.textContent = m.ref;
    el.onclick = () => notify(m.id);
    box.appendChild(el);
  });
}
renderFallback();
</script>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" onload="
try {
  if (!window.L) throw new Error('no L');
  document.getElementById('fallback').style.display='none';
  const map = L.map('map', { zoomControl: false, attributionControl: false }).setView(DATA.center, 13);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
  if (DATA.user) {
    L.marker(DATA.user, { icon: L.divIcon({ className: '', html: '<div class=user-dot></div>', iconSize: [14,14] }) }).addTo(map);
  }
  const bounds = [];
  DATA.markers.forEach(m => {
    bounds.push([m.lat, m.lng]);
    const icon = L.divIcon({ className: '', html: '<div class=pin>' + m.ref + '</div>', iconSize: [46, 30] });
    L.marker([m.lat, m.lng], { icon }).addTo(map).on('click', () => notify(m.id));
  });
  if (bounds.length > 1) map.fitBounds(bounds, { padding: [48, 72] });
} catch(e) { renderFallback(); }
" onerror="renderFallback()"></script>
</body>
</html>`;
  }, [markers, userLocation]);

  return (
    <View style={styles.wrap}>
      <WebView
        originWhitelist={["*"]}
        source={{ html }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        onMessage={(ev) => {
          try {
            const msg = JSON.parse(ev.nativeEvent.data) as { type?: string; routeId?: string };
            if (msg.type === "select_route" && msg.routeId && onSelectRoute) {
              onSelectRoute(msg.routeId);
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
  wrap: { width: "100%", height: 340, backgroundColor: colors.trangNga },
  webview: { flex: 1, backgroundColor: colors.trangNga },
});
