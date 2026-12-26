import assert from "node:assert/strict";
import test from "node:test";
import { resumeStop, type GeoStop } from "./gps";
import { createPickupMonitor, formatPickup, PICKUP_STALE_MS, pickupsAhead, type PickupStop } from "./pickups";

const STOPS = Array.from({ length: 10 }, (_, i) => ({ seq: i + 1, name: `Trạm ${i + 1}`, lat: 10.7 + i * 0.005, lng: 106.7 }));
const item = (seq: number, waiting = 1): PickupStop => ({ stop: { seq, name: `Trạm ${seq}` }, stops_away: 9, waiting });

test("bo tram da qua, dem lai so tram, gan nhat dung dau", () => {
  const list = pickupsAhead([item(7), item(5, 2), item(3)], STOPS, 4);
  assert.deepEqual(list.map((p) => [p.stop.seq, p.stops_away]), [[5, 1], [7, 3]]);
  assert.equal(formatPickup(list), "2 khách chờ · trạm kế (+1 trạm) · Trạm 5");
  assert.equal(formatPickup(pickupsAhead([item(4)], STOPS, 4)), "1 khách chờ · trạm này · Trạm 4");
  assert.equal(formatPickup(pickupsAhead([item(3)], STOPS, 4)), null);
});

test("khach da len thi an; mat mang qua 20 giay thi an, co lai thi hien", async () => {
  let at = 0;
  let seq: number | null = 4;
  let items: PickupStop[] = [item(5)];
  let fail = false;
  const seen: number[] = [];
  const asked: number[] = [];
  const m = createPickupMonitor({
    now: () => at,
    stopSeq: () => seq,
    fetch: async (s) => {
      asked.push(s);
      if (fail) throw new Error("mang");
      return items;
    },
    onChange: (list) => seen.push(list.length),
  });
  await m.poll();
  await m.poll();
  assert.deepEqual([seen, asked], [[1], [4, 4]]); // không đổi thì không báo lại
  items = [];
  await m.poll();
  items = [item(5)];
  await m.poll();
  fail = true;
  at = PICKUP_STALE_MS - 1;
  await m.poll();
  assert.deepEqual(seen, [1, 0, 1]);
  seq = null;
  at = PICKUP_STALE_MS;
  await m.poll();
  assert.deepEqual(seen, [1, 0, 1, 0]);
  fail = false;
  seq = 5;
  await m.poll();
  m.dispose();
  await m.poll();
  assert.deepEqual([seen, asked.at(-1)], [[1, 0, 1, 0, 1, 0], 5]);
});

const at = (i: number, accuracy: number | null = 10) => ({ lat: STOPS[i].lat, lng: 106.7, accuracy });

test("chinh tay xong: GPS chi tien khi chac chan toi tram phia sau", () => {
  assert.equal(resumeStop(STOPS, at(4), 4, 0), null); // vẫn ở trạm vừa chỉnh
  assert.equal(resumeStop(STOPS, at(3), 4, 0), null); // không tự lùi
  assert.equal(resumeStop(STOPS, { ...at(4), lat: STOPS[4].lat + 0.003 }, 4, 0), null); // gần trạm sau hơn nhưng chưa tới
  assert.equal(resumeStop(STOPS, at(5), 4, 0), 5);
  assert.equal(resumeStop(STOPS, at(5, 80), 4, 0), null);
  assert.equal(resumeStop(STOPS, at(5, null), 4, 0), null);
});

test("tuyen vong: khong nhay toi tram xa nam sat ben, nhung mat GPS lau thi van bat kip", () => {
  const loop: GeoStop[] = STOPS.map((s, i) => (i === 9 ? { ...s, lat: STOPS[2].lat } : s));
  assert.equal(resumeStop(loop, at(2), 1, 0), 2);
  assert.equal(resumeStop(loop, at(2), 2, 60_000), null);
  assert.equal(resumeStop(STOPS, at(8), 2, 0), null);
  assert.equal(resumeStop(STOPS, at(8), 2, 3 * 60_000), 8);
});

test("hai tram cach nhau 50 m: dung o tram truoc thi khong nhay sang tram sau", () => {
  const close: GeoStop[] = STOPS.map((s, i) => (i === 5 ? { ...s, lat: STOPS[4].lat + 0.00045 } : s));
  assert.equal(resumeStop(close, at(4), 4, 0), null);
  assert.equal(resumeStop(close, at(4), 3, 0), 4);
  assert.equal(resumeStop(close, { ...at(4), lat: close[5].lat }, 4, 0), 5);
});
