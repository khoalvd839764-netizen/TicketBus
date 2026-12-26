/** Hoạt ảnh lộ trình trong WebView: người đi bộ, xe buýt chạy dọc đường tới đúng trạm. Chạy sau khi có `map`, `DATA`, `notify`. */
export const TOUR_CSS = `
  .rider{position:relative;width:44px;height:44px;border-radius:22px;background:#FFFDF7;border:2.5px solid #075B3C;box-shadow:0 3px 9px rgba(6,40,28,.35);display:flex;align-items:center;justify-content:center;box-sizing:border-box}
  .rider.bus{background:#06281C;border-color:#E9B44C;border-radius:14px}
  .rider svg{width:30px;height:30px;overflow:visible}
  .rider.west svg{transform:scaleX(-1)}
  .rider b{position:absolute;top:47px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:12px;line-height:1;padding:4px 7px;border-radius:7px;background:#06281C;color:#FFFDF7}
  .rider.bus b{color:#E9B44C}
  .limb{animation:step .5s ease-in-out infinite alternate}
  .limb.back{animation-direction:alternate-reverse}
  .rider.bus svg{animation:ride .28s ease-in-out infinite alternate}
  .rider.wait svg{animation:wait 1.1s ease-in-out infinite alternate}
  .rider.wait .limb{animation:none}
  .rider.wait::after{content:"";position:absolute;inset:-9px;border-radius:50%;border:3px solid #E9B44C;animation:ring 1.6s ease-out infinite}
  @keyframes wait{from{transform:translateY(0)}to{transform:translateY(-1.6px)}}
  .rider.still .limb,.rider.still svg{animation:none}
  .ring{width:26px;height:26px;border-radius:13px;border:4px solid #E9B44C;box-sizing:border-box;animation:ring .7s ease-out forwards}
  @keyframes step{from{transform:rotate(-26deg)}to{transform:rotate(26deg)}}
  @keyframes ride{from{transform:translateY(-.7px)}to{transform:translateY(.7px)}}
  @keyframes ring{from{transform:scale(.4);opacity:1}to{transform:scale(2);opacity:0}}
  @media(prefers-reduced-motion:reduce){.limb,.rider.bus svg,.ring,.rider.wait svg,.rider.wait::after{animation:none}}
`;

const WALKER =
  '<svg viewBox="0 0 24 24" fill="none" stroke="#075B3C" stroke-width="2.4" stroke-linecap="round"><circle cx="12.6" cy="3.6" r="2.3" fill="#075B3C" stroke="none"/><path d="M12.3 7.6L11.8 14"/><path class="limb" style="transform-origin:12.2px 8.4px" d="M12.2 8.4L12 13"/><path class="limb back" style="transform-origin:12.2px 8.4px" d="M12.2 8.4L12 13"/><path class="limb" style="transform-origin:11.8px 14px" d="M11.8 14L11.8 21.6"/><path class="limb back" style="transform-origin:11.8px 14px" d="M11.8 14L11.8 21.6"/></svg>';
const BUS =
  '<svg viewBox="0 0 24 24"><rect x="4" y="2.5" width="16" height="17" rx="3.6" fill="#075B3C" stroke="#E9B44C" stroke-width="1.5"/><rect x="6.4" y="6.4" width="11.2" height="7" rx="1.8" fill="#FFFDF7"/><circle cx="12" cy="9" r="1.5" fill="#075B3C"/><path d="M9.4 13.4c0-3.4 5.2-3.4 5.2 0z" fill="#075B3C"/><path d="M9.5 4.6h5" stroke="#E9B44C" stroke-width="1.3" stroke-linecap="round"/><circle cx="7.7" cy="16.4" r="1.2" fill="#FFD98A"/><circle cx="16.3" cy="16.4" r="1.2" fill="#FFD98A"/><path d="M7.2 20v1.6M16.8 20v1.6" stroke="#E9B44C" stroke-width="2.2" stroke-linecap="round"/></svg>';

export const TOUR_JS = `
(function(){
  const ART = { WALK: ${JSON.stringify(WALKER)}, BUS: ${JSON.stringify(BUS)} };
  const legs = (DATA.tour || []).map((leg, index) => {
    return measure({ index, mode: leg.mode, label: leg.label }, leg.path);
  }).filter(l => l.total > 1);
  function measure(leg, path){
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i-1] + map.distance(path[i-1], path[i]));
    leg.path = path; leg.cum = cum; leg.total = cum[cum.length-1] || 0;
    leg.ms = leg.mode === "BUS" ? Math.min(7000, Math.max(3000, leg.total / 1.6)) : Math.min(4000, Math.max(1800, leg.total * 6));
    return leg;
  }
  const calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0, timer = 0, rider = null, trail = null, seg = 0, camera = true;
  // Khách tự kéo, phóng bản đồ thì thôi tự chuyển khung nhìn
  map.getContainer().addEventListener("touchstart", () => { camera = false; }, { passive: true });
  map.on("dragstart", () => notify({ type: "map_drag" }));

  function clear(){
    cancelAnimationFrame(raf); clearTimeout(timer);
    if (rider) map.removeLayer(rider);
    if (trail) map.removeLayer(trail);
    rider = trail = null;
  }
  function badge(kind, label, extra){
    return L.divIcon({
      className: "",
      html: '<div class="rider ' + (kind === "BUS" ? "bus" : kind === "WAIT" ? "wait" : "walk") + (extra || "") + (calm ? " still" : "") + '">' + ART[kind === "BUS" ? "BUS" : "WALK"] + (label ? '<b>' + label + '</b>' : '') + '</div>',
      iconSize: [44,44], iconAnchor: [22,22],
    });
  }
  function put(leg){
    if (rider) map.removeLayer(rider);
    if (trail) map.removeLayer(trail);
    const west = leg.mode === "WALK" && leg.path[leg.path.length-1][1] < leg.path[0][1];
    trail = L.polyline([leg.path[0]], { color: "#E9B44C", weight: 7, opacity: .95, interactive: false }).addTo(map);
    rider = L.marker(leg.path[0], { icon: badge(leg.mode, leg.label, west ? " west" : ""), zIndexOffset: 1000, interactive: false }).addTo(map);
    seg = 0;
  }
  function moveTo(leg, meters){
    while (seg < leg.cum.length - 2 && leg.cum[seg+1] < meters) seg++;
    const a = leg.path[seg], b = leg.path[seg+1], span = leg.cum[seg+1] - leg.cum[seg];
    const k = span ? Math.min(1, (meters - leg.cum[seg]) / span) : 1;
    const at = [a[0] + (b[0]-a[0])*k, a[1] + (b[1]-a[1])*k];
    rider.setLatLng(at);
    trail.setLatLngs(leg.path.slice(0, seg+1).concat([at]));
  }
  function ring(at){
    const r = L.marker(at, { icon: L.divIcon({ className: "", html: '<div class="ring"></div>', iconSize: [26,26], iconAnchor: [13,13] }), interactive: false }).addTo(map);
    setTimeout(() => map.removeLayer(r), 750);
  }
  function run(list, i){
    const leg = list[i];
    put(leg);
    if (list.length > 1) notify({ type: "tour_leg", index: leg.index });
    if (calm) return;
    const fly = camera && list.length > 1;
    if (fly) map.flyToBounds(L.latLngBounds(leg.path), { padding: [60, 60], maxZoom: 17, duration: .8 });
    let start = 0;
    const frame = (now) => {
      if (!start) start = now;
      const t = Math.min(1, (now - start) / leg.ms);
      const eased = t < .5 ? 2*t*t : 1 - Math.pow(-2*t+2, 2) / 2;
      moveTo(leg, leg.total * eased);
      if (t < 1) { raf = requestAnimationFrame(frame); return; }
      ring(leg.path[leg.path.length-1]);
      const last = i === list.length - 1;
      timer = setTimeout(() => run(list, last ? 0 : i + 1), last ? 1800 : 650);
    };
    timer = setTimeout(() => { raf = requestAnimationFrame(frame); }, fly ? 950 : 350);
  }
  /* which: null cả lộ trình, số thì chỉ chặng đó, -1 dừng. waiting: đứng chờ xe ở đầu chặng */
  let scene = "WALK", onRoute = false, only = null, following = false;
  window.tbPlay = function(which, waiting){
    clear();
    only = which;
    camera = true;
    const list = which === null ? legs : legs.filter(l => l.index === which);
    // Đang bám vị trí khách thì không chuyển khung nhìn sang cả chặng
    const stay = following && onRoute && me;
    if (stay) map.setView(me.getLatLng(), Math.max(map.getZoom(), 17), { animate: false });
    else if (which !== null && list.length) map.fitBounds(L.latLngBounds(list[0].path), { padding: [56, 56], maxZoom: 17 });
    if (!list.length) { scene = "DOT"; dress(); return; }
    scene = waiting ? "WAIT" : list[0].mode;
    if (waiting && !stay) map.setView(list[0].path[0], 17);
    dress();
    if (only !== null && onRoute) return;
    if (!waiting) { run(list, 0); return; }
    rider = L.marker(list[0].path[0], { icon: badge("WAIT", "Chờ " + list[0].label.toLowerCase()), zIndexOffset: 1000, interactive: false }).addTo(map);
  };
  /* Đang đi thật trên lộ trình thì chính vị trí của khách mang hình người đi bộ, người chờ hoặc xe */
  function dress(){
    if (!me) return;
    me.setIcon(onRoute && scene !== "DOT" ? badge(scene, "Bạn") : L.divIcon({ className: "", html: '<div class="user-dot"></div>', iconSize: [20,20], iconAnchor: [10,10] }));
  }
  let me = null, halo = null;
  window.tbUser = function(lat, lng, acc, follow, near){
    const at = [lat, lng];
    if (!me) {
      halo = L.circle(at, { radius: acc, color: "#075B3C", weight: 1, fillOpacity: .1, interactive: false }).addTo(map);
      me = L.marker(at, { icon: L.divIcon({ className: "", html: '<div class="user-dot"></div>', iconSize: [20,20], iconAnchor: [10,10] }), zIndexOffset: 1200, interactive: false }).addTo(map);
    }
    me.setLatLng(at); halo.setLatLng(at); halo.setRadius(acc);
    if (near !== onRoute) {
      onRoute = near;
      dress();
      if (only !== null && near) { clear(); }
      else if (only !== null && scene !== "DOT") window.tbPlay(only, scene === "WAIT");
    }
    // Vừa bật bám thì không chạy hiệu ứng: đang phóng dở thì Leaflet bỏ qua lệnh sau
    if (follow) map.setView(at, Math.max(map.getZoom(), 17), { animate: following });
    following = follow;
  };
  /* Thay đường thẳng của một chặng đi bộ bằng đường theo phố. replay: đường mới, hoạt ảnh xem thử chạy lại theo đó */
  window.tbPath = function(index, path, replay){
    const line = lines["leg-" + index];
    if (line) line.setLatLngs(path);
    const leg = legs.find(l => l.index === index);
    if (!replay || !leg || path.length < 2) return;
    measure(leg, path);
    if (only === index && !onRoute && scene === "WALK") window.tbPlay(index, false);
  };
  /* Tấm chỉ dẫn cao thấp theo từng bước nên khung bản đồ đổi cỡ */
  map.on("resize", () => { if (following && me) map.setView(me.getLatLng(), map.getZoom(), { animate: false }); });
  notify({ type: "tour_ready" });
})();
`;
