import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@ticketbus/api-client";
import { buildDeviceStatusReport, isDeviceSuspendedError, safeReadBatteryLevel } from "./deviceStatus";

test("buildDeviceStatusReport gui blacklist_version khi co va luon gui device_time_ms", () => {
  assert.deepEqual(
    buildDeviceStatusReport({
      appVersion: "0.2.4",
      pendingCount: 3,
      blacklistVersion: 7,
      deviceTimeMs: 1700000000123,
    }),
    {
      app_version: "0.2.4",
      pending_count: 3,
      blacklist_version: 7,
      device_time_ms: 1700000000123,
    },
  );

  const withoutBl = buildDeviceStatusReport({
    appVersion: "0.2.4",
    pendingCount: 0,
    deviceTimeMs: 1700000000999,
  });
  assert.equal("blacklist_version" in withoutBl, false);
  assert.equal(withoutBl.device_time_ms, 1700000000999);
});

test("isDeviceSuspendedError nhan dien ca DEVICE_SUSPENDED va device_status=SUSPENDED", () => {
  assert.equal(
    isDeviceSuspendedError(new ApiError({ type: "about:blank", title: "", status: 403, detail: "", code: "DEVICE_SUSPENDED" })),
    true,
  );
  assert.equal(
    isDeviceSuspendedError(
      new ApiError({
        type: "about:blank",
        title: "",
        status: 403,
        detail: "",
        code: "DEVICE_NOT_ACTIVE",
        device_status: "SUSPENDED",
      } as never),
    ),
    true,
  );
  assert.equal(
    isDeviceSuspendedError(new ApiError({ type: "about:blank", title: "", status: 403, detail: "", code: "DEVICE_REVOKED" })),
    false,
  );
  assert.equal(isDeviceSuspendedError(new Error("x")), false);
});

test("buildDeviceStatusReport gui phan tram pin, bo qua khi may khong doc duoc", () => {
  const base = { appVersion: "0.2.4", pendingCount: 0, deviceTimeMs: 1 };
  assert.equal(buildDeviceStatusReport({ ...base, batteryLevel: 0.466 }).battery_pct, 47);
  assert.equal(buildDeviceStatusReport({ ...base, batteryLevel: 0 }).battery_pct, 0);
  assert.equal("battery_pct" in buildDeviceStatusReport({ ...base, batteryLevel: -1 }), false);
  assert.equal("battery_pct" in buildDeviceStatusReport(base), false);
});

test("safeReadBatteryLevel khong nem loi khi doc pin loi dong bo hoac bat dong bo", async () => {
  assert.equal(await safeReadBatteryLevel(async () => 0.75), 0.75);
  assert.equal(await safeReadBatteryLevel(async () => -1), undefined);
  assert.equal(await safeReadBatteryLevel(async () => Number.NaN), undefined);
  assert.equal(await safeReadBatteryLevel(async () => 1.2), undefined);
  assert.equal(
    await safeReadBatteryLevel(async () => {
      throw new Error("battery unavailable");
    }),
    undefined,
  );
  assert.equal(
    await safeReadBatteryLevel(() => {
      throw new Error("native module missing");
    }),
    undefined,
  );
});
