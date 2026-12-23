import assert from "node:assert/strict";
import test from "node:test";
import { freshPosition, startVehicleGpsSender, wantsVehiclePosition } from "./vehicleGps";

test("chi tuyen theo so tram co bat APP", () => {
  assert.equal(wantsVehiclePosition("STOP_COUNT", ["APP"]), true);
  assert.equal(wantsVehiclePosition("STOP_COUNT", ["READER"]), false);
  assert.equal(wantsVehiclePosition("FLAT", ["APP"]), false);
});

test("vi tri cu khong gui, gio do duoc chinh lech", () => {
  const fix = { lat: 10, lng: 106, accuracy_m: 5, at: 100_000 };
  assert.equal(freshPosition(fix, 200_000, 0), null);
  assert.equal(freshPosition(fix, 105_000, 1000)?.recorded_at, new Date(101_000).toISOString());
});

test("khong chong luot khi lan gui truoc chua xong", async () => {
  let sends = 0;
  const stop = startVehicleGpsSender({
    intervalMs: 5,
    isOnline: () => true,
    getTripContext: () => ({ trip_id: "t" }),
    getPosition: async () => ({ lat: 1, lng: 2, recorded_at: "2026-12-23T00:00:00Z" }),
    send: () => {
      sends += 1;
      return new Promise(() => undefined);
    },
  });
  await new Promise((r) => setTimeout(r, 30));
  stop();
  assert.equal(sends, 1);
});
