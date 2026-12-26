import assert from "node:assert/strict";
import test from "node:test";
import type { PickupResponse, WalkRouteResponse } from "@ticketbus/api-client";
import type { GuideFix, LatLng } from "./guide";
import { createLeaveWatch, pickupPlace, pickupText } from "./pickup";
import { createRerouter, metres, stepMarks, viewWalk, walkTitle } from "./walk";

// Đi về phía đông 0,002 độ (≈ 218 m) rồi rẽ trái lên bắc 0,001 độ (≈ 111 m)
const ROUTE: WalkRouteResponse = {
  distance_m: 329,
  path: [[10.8, 106.7], [10.8, 106.702], [10.801, 106.702]],
  steps: [
    { text: "Đi theo Lê Lợi", turn: "depart", distance_m: 218, lat: 10.8, lng: 106.7 },
    { text: "Rẽ trái vào Đồng Khởi", turn: "left", distance_m: 111, lat: 10.8, lng: 106.702 },
    { text: "Tới nơi", turn: "arrive", distance_m: 0, lat: 10.801, lng: 106.702 },
  ],
};
const MARKS = stepMarks(ROUTE);
const fix = (lat: number, lng: number, more: Partial<GuideFix> = {}): GuideFix => ({ lat, lng, accuracy: 10, speed: 1, ...more });

test("chỉ dẫn kế tiếp và quãng còn lại đổi theo vị trí", () => {
  const start = viewWalk(ROUTE, MARKS, fix(10.8, 106.7));
  assert.equal(walkTitle(start), "220 m nữa rẽ trái vào Đồng Khởi");
  assert.ok(Math.abs(start.remaining - 329) < 3);

  const corner = viewWalk(ROUTE, MARKS, fix(10.8, 106.7019), start.along);
  assert.equal(walkTitle(corner), "Rẽ trái vào Đồng Khởi");

  const after = viewWalk(ROUTE, MARKS, fix(10.8005, 106.702), corner.along);
  assert.deepEqual([after.next.turn, after.off], ["arrive", false]);
  assert.ok(after.remaining > 50 && after.remaining < 60);
  assert.equal(after.ahead.length, 2); // phần đã đi được bỏ khỏi bản đồ
});

test("lệch đường: giữ quãng đã đi; GPS kém thì không kết luận", () => {
  const off = viewWalk(ROUTE, MARKS, fix(10.7992, 106.701), 50);
  assert.deepEqual([off.off, off.along], [true, 50]);
  assert.equal(viewWalk(ROUTE, MARKS, fix(10.7992, 106.701, { accuracy: 90 }), 50).off, false);
  assert.equal(viewWalk(ROUTE, MARKS, fix(10.7998, 106.701), 50).off, false); // lề đường bên kia
});

test("hỏi lại đường: lệch ba lần liền, không dồn dập", () => {
  let now = 0;
  const r = createRerouter(() => now);
  assert.deepEqual([r.shouldAsk(null), r.shouldAsk(null)], [true, false]);
  now = 20_000;
  assert.equal(r.shouldAsk(null), true); // lần trước lỗi thì thử lại
  now = 40_000;
  assert.deepEqual([true, true, false, true, true, true].map((off) => r.shouldAsk(off)), [false, false, false, false, false, true]);
  assert.deepEqual([true, true, true].map((off) => r.shouldAsk(off)), [false, false, false]);
  r.reset();
  assert.equal(r.shouldAsk(null), true);
});

test("làm tròn khoảng cách", () => {
  assert.deepEqual([3, 87, 996, 1240].map(metres), ["10 m", "90 m", "1,0 km", "1,2 km"]);
});

const STOP: LatLng = [10.8, 106.7];

test("chỉ báo xe được khi ở gần trạm và GPS đủ tốt", () => {
  assert.equal(pickupPlace(null, STOP), "NO_GPS");
  assert.equal(pickupPlace(fix(10.8005, 106.7), STOP), "AT_STOP");
  assert.equal(pickupPlace(fix(10.8015, 106.7), STOP), "FAR");
  assert.equal(pickupPlace(fix(10.8, 106.7, { accuracy: 70 }), STOP), "WEAK");
});

test("rời trạm phải thấy ba lần liền, GPS nhảy một lần thì bỏ qua", () => {
  const left = createLeaveWatch();
  const away = fix(10.803, 106.7);
  assert.deepEqual([away, away, fix(10.8, 106.7), away, away, away].map((f) => left(f, STOP)), [false, false, false, false, false, true]);
  const weak = createLeaveWatch();
  assert.ok(![1, 2, 3, 4].some(() => weak(fix(10.803, 106.7, { accuracy: 120 }), STOP)));
});

test("không hứa khi chưa có xe nào nhận", () => {
  const base: PickupResponse = {
    request_id: "p", status: "OPEN", stop: { seq: 8, name: "Trạm 8" }, routes: ["19"], expires_at: "",
    delivered: false, nearest_bus: null, show_stops: 5,
  };
  const none = pickupText(base, false);
  assert.deepEqual([none.tone, none.title], ["wait", "Chưa xe nào nhận được"]);
  assert.match(pickupText({ ...base, nearest_bus: { route_ref: "19", stops_away: 9 } }, false).title, /còn 9 trạm/);
  const ok = { ...base, delivered: true, nearest_bus: { route_ref: "19", stops_away: 3 } };
  assert.deepEqual([pickupText(ok, false).tone, pickupText(ok, false).title], ["ok", "Đã báo tới xe tuyến 19, còn 3 trạm"]);
  assert.match(pickupText({ ...ok, nearest_bus: { route_ref: "19", stops_away: 0 } }, false).title, /đang tới trạm này/);
  assert.equal(pickupText(ok, true).tone, "wait"); // điện thoại mất mạng thì không giữ câu "đã báo"
  for (const p of [base, ok]) assert.match(pickupText(p, false).note, /vẫy xe/);
});
