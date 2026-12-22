"""Tạo demo/metro.html: tuyến metro, ga và trạm buýt kết nối (dữ liệu OSM).

Chạy: python3 data/etl/build_metro.py
"""
import json
from html import escape
from math import asin, cos, radians, sin, sqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NEAR_M = 300


def meters(a, b):
    la1, lo1, la2, lo2 = map(radians, (*a, *b))
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin((lo2 - lo1) / 2) ** 2
    return 12_742_000 * asin(sqrt(h))


def load(name):
    return json.loads((ROOT / "data" / "raw" / name).read_text(encoding="utf-8"))["elements"]


metro = load("hcm_metro_raw.json")
bus = load("hcm_bus_raw.json")
nodes = {e["id"]: e for e in metro if e["type"] == "node"}
bus_stops = [(e["lat"], e["lon"], e["id"]) for e in bus if e["type"] == "node"]
bus_routes = [e for e in bus if e["type"] == "relation"]

lines, stations = [], []
for r in metro:
    if r["type"] != "relation" or "construction:route" in r["tags"]:
        continue  # bỏ tuyến đang xây
    t = r["tags"]
    lines.append({
        "ref": t.get("ref", ""),
        "name": escape(t.get("name", "")),
        "paths": [[[p["lat"], p["lon"]] for p in m["geometry"]]
                  for m in r["members"] if m["type"] == "way" and "geometry" in m],
    })
    # Lấy thứ tự ga theo chiều Bến Thành -> Suối Tiên của tuyến số 1
    if t.get("ref") == "L1" and t.get("from") == "Bến Thành":
        km, prev = 0.0, None
        for m in r["members"]:
            if m["type"] != "node":
                continue
            pos = (m["lat"], m["lon"])
            if prev:
                km += meters(prev, pos) / 1000
            prev = pos
            near = {sid for la, lo, sid in bus_stops if meters(pos, (la, lo)) <= NEAR_M}
            refs = sorted({x["tags"].get("ref", "?") for x in bus_routes
                           if any(mm["type"] == "node" and mm["ref"] in near for mm in x["members"])})
            stations.append({
                "name": escape(nodes[m["ref"]].get("tags", {}).get("name", "(chưa có tên)")),
                "pos": pos, "km": round(km, 2), "stops": len(near),
                "bus": [escape(x) for x in refs],
            })

data = json.dumps({"lines": lines, "stations": stations}, ensure_ascii=False, separators=(",", ":"))

page = """<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>TicketBus – Metro TP.HCM</title>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script src="../config.js" onerror="window.CONFIG={}"></script>
<style>body{margin:0;display:flex;height:100vh;font:13px/1.4 system-ui,sans-serif}
aside{width:320px;overflow-y:auto;border-right:1px solid #ddd}h1{font-size:16px;margin:12px}
#map{flex:1}li{list-style:none;padding:7px 12px;border-bottom:1px solid #eee;cursor:pointer}
li:hover{background:#eef3fb}ul{margin:0;padding:0}small{color:#5b6475;display:block}p{margin:0 12px 10px;color:#5b6475}</style></head>
<body><aside><h1>Metro TP.HCM</h1><p>Tuyến số 1: Bến Thành – Suối Tiên. Km là xấp xỉ. Nguồn: © OpenStreetMap contributors.</p><ul id="list"></ul></aside><div id="map"></div>
<script>
const D=__DATA__;
const map=L.map('map').setView([10.81,106.74],12);
const KEY=(window.CONFIG&&window.CONFIG.MAPTILER_KEY)||'';
if(KEY)L.tileLayer('https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key='+KEY,{tileSize:512,zoomOffset:-1,maxZoom:20,attribution:'© MapTiler © OpenStreetMap contributors'}).addTo(map);
else L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map);
D.lines.forEach(l=>l.paths.forEach(p=>L.polyline(p,{color:'#0079b8',weight:5}).bindTooltip(l.ref+' · '+l.name).addTo(map)));
const list=document.getElementById('list');
D.stations.forEach((s,i)=>{
  const bus=s.bus.length?s.bus.join(', '):'chưa thấy';
  const m=L.circleMarker(s.pos,{radius:7,color:'#0079b8',weight:3,fillColor:'#fff',fillOpacity:1})
    .bindPopup('<b>'+s.name+'</b><br>km '+s.km+'<br>Tuyến buýt trong 300 m: '+bus).addTo(map);
  const li=document.createElement('li');
  li.innerHTML='<b>'+(i+1)+'. '+s.name+'</b><small>km '+s.km+' · '+s.stops+' trạm buýt gần</small><small>Buýt: '+bus+'</small>';
  li.onclick=()=>{map.setView(s.pos,16);m.openPopup();};
  list.appendChild(li);
});
</script></body></html>
"""
(ROOT / "demo" / "metro.html").write_text(page.replace("__DATA__", data), encoding="utf-8")
print(len(lines), "lượt tuyến,", len(stations), "ga, dài", stations[-1]["km"], "km")
for s in stations:
    print(f'{s["name"]:26} km {s["km"]:6} trạm {s["stops"]:3} tuyến {len(s["bus"])}')
