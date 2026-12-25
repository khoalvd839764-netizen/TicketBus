import assert from "node:assert/strict";
import test from "node:test";
import type { JourneyLeg } from "@ticketbus/api-client";
import { buildSteps, distance, isOnLeg, projectOn, stopsLeft, viewStep, type GuideFix, type LatLng } from "./guide";

// Đường thẳng về phía đông, 0,01 độ kinh ≈ 1.092 m
const P = (x: number): LatLng => [10.8, 106.7 + x];
const ride: LatLng[] = [P(0.01), P(0.02), P(0.03)];
const LEGS: JourneyLeg[] = [
  { mode: "WALK", distance_m: 500, duration_min: 6, path: [P(0.005), P(0.01)] },
  {
    mode: "BUS",
    route: { id: "r", ref: "43", name: "" },
    direction: "OUT",
    from_stop: { seq: 1, name: "A", lat: 10.8, lng: 106.71 },
    to_stop: { seq: 4, name: "D", lat: 10.8, lng: 106.73 },
    stops_count: 3,
    wait_min: 10,
    duration_min: 7,
    fare: { on_board: 7000, expected: 7000, free_transfer: false },
    path: ride,
  },
  { mode: "WALK", distance_m: 100, duration_min: 2, path: [P(0.03), P(0.031)] },
];
const fix = (x: number, more: Partial<GuideFix> = {}): GuideFix => ({ lat: 10.8, lng: 106.7 + x, accuracy: 10, speed: 0, ...more });
const [walk, board, bus, last] = buildSteps(LEGS, "Nhà");

test("mỗi chặng xe tách thành chờ lên và ngồi trên xe", () => {
  assert.deepEqual([walk, board, bus, last].map((s) => [s.kind, s.targetName]), [["WALK", "A"], ["BOARD", "A"], ["RIDE", "D"], ["WALK", "Nhà"]]);
});

test("đi bộ: tới gần trạm mới tính là tới, GPS kém thì không", () => {
  assert.equal(viewStep(walk, fix(0.006)).arrived, false);
  assert.equal(viewStep(walk, fix(0.0099)).arrived, true);
  assert.equal(viewStep(walk, fix(0.0099, { accuracy: 200 })).arrived, false);
});

test("chờ xe: đi bộ dọc đường không bị tính là đã lên xe", () => {
  assert.equal(viewStep(board, fix(0.013, { speed: 1.4 })).arrived, false);
  assert.equal(viewStep(board, fix(0.0101, { speed: 8 })).arrived, false);
  assert.equal(viewStep(board, fix(0.013, { speed: 8 })).arrived, true);
  assert.equal(viewStep(board, fix(0.013, { speed: null })).arrived, false);
});

test("trên xe: nhắc trước 500 m, tới trạm, lệch tuyến", () => {
  assert.deepEqual([viewStep(bus, fix(0.015)).near, viewStep(bus, fix(0.026)).near], [false, true]);
  assert.equal(viewStep(bus, fix(0.0298)).arrived, true);
  const away = viewStep(bus, fix(0.015, { lat: 10.81 }), 400);
  assert.deepEqual([away.offRoute, away.arrived, away.near, away.along], [true, false, false, 400]);
});

test("đường đi rồi quay lại: không nhảy về đoạn đã qua", () => {
  const loop: LatLng[] = [P(0), P(0.02), P(0)];
  const half = distance(P(0), P(0.02));
  assert.ok(projectOn(loop, P(0.01), 0).along < half);
  assert.ok(projectOn(loop, P(0.01), half).along > half);
});

test("đếm trạm còn lại", () => {
  const stops = [P(0.015), P(0.02), P(0.03)];
  assert.equal(stopsLeft(ride, stops, 0), 3);
  assert.equal(stopsLeft(ride, stops, distance(P(0.01), P(0.021))), 1);
});

test("làn về gần hơn vài mét vẫn giữ lượt đi đang chạy", () => {
  const back: LatLng[] = [P(0), P(0.03), [10.80005, 106.73], [10.80005, 106.7]];
  assert.ok(projectOn(back, [10.80004, 106.705], 400).along < 700);
});

test("xem thử từ xa thì không coi là đang trên chặng", () => {
  assert.deepEqual([isOnLeg(walk, fix(0.007)), isOnLeg(board, fix(0.0101)), isOnLeg(board, fix(0.02)), isOnLeg(bus, fix(0.02))], [true, true, false, true]);
  assert.equal(isOnLeg(bus, fix(0.02, { lat: 10.9 })), false);
});
