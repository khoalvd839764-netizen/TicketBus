/**
 * Tạo HTML bản đồ WebView an toàn (FE14):
 * - Đóng gói sẵn Leaflet CSS/JS, không tải từ unpkg.com
 * - Thoát ký tự dữ liệu ngoài (kể cả </script>) trước khi đưa vào HTML
 * - Ghi nguồn Overture Maps và OpenStreetMap
 * Không phụ thuộc React Native để test được bằng node:test.
 */

import { TOUR_CSS, TOUR_JS } from "./tourScript";

export interface MapMarkerData {
  id: string;
  ref: string;
  name: string;
  lat: number;
  lng: number;
  kind?: "ROUTE" | "ORIGIN" | "DEST" | "STOP";
}

export interface MapPolylineData {
  id: string;
  color: string;
  dashed?: boolean;
  points: Array<[number, number]>;
}

/** Một chặng của hoạt ảnh lộ trình. */
export interface MapTourLeg {
  mode: "WALK" | "BUS";
  label: string;
  path: Array<[number, number]>;
}

export function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Mã hóa JSON an toàn để nhúng trực tiếp trong thẻ <script>. */
export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

/** Máy chủ của mình lấy hộ ảnh, dùng khi mạng của khách không tới được OpenStreetMap. */
export const tileSources = (baseUrl: string, preferBackup: boolean): string[] => {
  const own = `${baseUrl}/tiles/{z}/{x}/{y}.png`;
  return preferBackup ? [own, OSM_TILES] : [OSM_TILES, own];
};

export function buildMapHtml(opts: {
  center: [number, number];
  user: [number, number] | null;
  markers: MapMarkerData[];
  polylines?: MapPolylineData[];
  leafletCss: string;
  leafletJs: string;
  pickEnabled?: boolean;
  tour?: MapTourLeg[];
  /** Nguồn ảnh nền theo thứ tự thử; nguồn đầu không tải được thì chuyển sang nguồn kế. */
  tiles?: string[];
  /** Khoảng đệm phía trên khi fitBounds (ví dụ tránh ô tìm nổi). */
  padTop?: number;
}): string {
  const safeMarkers = opts.markers.map((m) => ({
    ...m,
    ref: escapeHtml(m.ref),
    name: escapeHtml(m.name),
  }));
  const payload = safeJsonForScript({
    center: opts.center,
    user: opts.user,
    markers: safeMarkers,
    polylines: opts.polylines ?? [],
    pickEnabled: !!opts.pickEnabled,
    tiles: opts.tiles?.length ? opts.tiles : [OSM_TILES],
    padTop: opts.padTop,
    tour: (opts.tour ?? []).map((l) => ({ ...l, label: escapeHtml(l.label) })),
  });
  const safeCss = opts.leafletCss.replace(/<\/style/gi, "<\\/style");
  const safeJs = opts.leafletJs.replace(/<\/script/gi, "<\\/script");

  return `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>${safeCss}</style>
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#DCF3E3;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
  .grid{position:absolute;inset:0;background-image:linear-gradient(to right,rgba(7,91,60,.08) 1px,transparent 1px),linear-gradient(to bottom,rgba(7,91,60,.08) 1px,transparent 1px);background-size:36px 36px}
  .pin{background:#06281C;color:#E9B44C;font-weight:800;font-size:13px;padding:3px 8px;border-radius:8px;border:1.5px solid #E9B44C;box-shadow:0 2px 6px rgba(0,0,0,.22);white-space:nowrap;cursor:pointer;transform:translate(-50%,-50%)}
  .pin-origin{background:#075B3C;color:#FFFDF7;border-color:#FFFDF7}
  .pin-dest{background:#B4322B;color:#FFFDF7;border-color:#FFFDF7}
  .pin-stop{background:#FFFDF7;color:#06281C;border-color:#075B3C;font-size:11px;padding:2px 6px}
  .user-dot{width:14px;height:14px;border-radius:50%;background:#075B3C;border:3px solid #FFFDF7;box-shadow:0 0 0 4px rgba(7,91,60,.25)}
  .attr{position:fixed;right:6px;bottom:6px;font-size:10px;color:#4D5F55;background:rgba(255,253,247,.88);padding:2px 6px;border-radius:6px;z-index:900}
  .fallback{position:absolute;inset:0;z-index:1}
${opts.tour?.length ? TOUR_CSS : ""}</style>
</head>
<body>
<div id="map"><div class="grid"></div><div id="fallback" class="fallback"></div></div>
<div class="attr">© Overture Maps · © OpenStreetMap contributors</div>
<script>${safeJs}</script>
<script>
const DATA = ${payload};
function notify(msg){
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
}
function escapeText(s){
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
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
    el.className = "pin" + (m.kind === "ORIGIN" ? " pin-origin" : m.kind === "DEST" ? " pin-dest" : "");
    el.style.position = "absolute";
    el.style.left = Math.round(x) + "px";
    el.style.top = Math.round(y) + "px";
    el.textContent = m.ref;
    el.onclick = () => notify({type:"select_route", routeId:m.id});
    box.appendChild(el);
  });
}
try {
  if (!window.L) throw new Error("no L");
  document.getElementById("fallback").style.display = "none";
  const map = L.map("map", { zoomControl: false, attributionControl: false }).setView(DATA.center, 13);
  // Chưa tải được ảnh nào mà đã lỗi, hoặc chờ quá lâu, thì đổi nguồn
  (function useTiles(i){
    const layer = L.tileLayer(DATA.tiles[i], { maxZoom: 18 });
    let settled = false;
    const next = () => {
      if (settled || i + 1 >= DATA.tiles.length) return;
      settled = true;
      map.removeLayer(layer);
      useTiles(i + 1);
    };
    layer.on("tileload", () => { if (!settled) { settled = true; notify({ type: "tiles_ok", url: DATA.tiles[i] }); } });
    layer.on("tileerror", next);
    setTimeout(next, 4000);
    layer.addTo(map);
  })(0);
  if (DATA.pickEnabled) {
    map.on("click", (e) => notify({ type: "pick_point", lat: e.latlng.lat, lng: e.latlng.lng }));
  }
  const bounds = [], lines = {};
  (DATA.polylines || []).forEach(pl => {
    if (!pl.points || pl.points.length < 2) return;
    pl.points.forEach(pt => bounds.push(pt));
    // Viền trắng để vạch nổi trên nền phố
    lines[pl.id] = [
      L.polyline(pl.points, { color: "#FFFFFF", weight: 10, opacity: 0.9, interactive: false }).addTo(map),
      L.polyline(pl.points, {
        color: pl.color || "#075B3C",
        weight: 6,
        dashArray: pl.dashed ? "2,10" : null,
        interactive: false,
      }).addTo(map),
    ];
  });
  if (DATA.user) {
    L.marker(DATA.user, { icon: L.divIcon({ className: "", html: '<div class="user-dot"></div>', iconSize: [14,14] }) }).addTo(map);
  }
  DATA.markers.forEach(m => {
    bounds.push([m.lat, m.lng]);
    const cls = m.kind === "ORIGIN" ? "pin pin-origin" : m.kind === "DEST" ? "pin pin-dest" : m.kind === "STOP" ? "pin pin-stop" : "pin";
    const div = document.createElement("div");
    div.className = cls;
    div.textContent = m.ref;
    const icon = L.divIcon({ className: "", html: div.outerHTML, iconSize: [null, null] });
    const mk = L.marker([m.lat, m.lng], { icon }).addTo(map);
    if (m.name) mk.bindTooltip(escapeText(m.name));
    mk.on("click", () => notify({ type: "select_route", routeId: m.id }));
  });
  if (bounds.length > 1) {
    map.fitBounds(
      bounds,
      DATA.padTop
        ? { paddingTopLeft: [44, DATA.padTop], paddingBottomRight: [44, 60], animate: false }
        : { padding: [44, 60], animate: false },
    ); // đang phóng dở thì Leaflet bỏ qua lệnh sau
  }
${opts.tour?.length ? TOUR_JS : ""}} catch(e) {
  renderFallback();
}
</script>
</body>
</html>`;
}
