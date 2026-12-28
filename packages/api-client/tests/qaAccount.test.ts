import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, createApiClient } from "../src";
import { createMockServer } from "../src/mock/mockFetch";
import { admin, adminLogin, passenger } from "./helpers";

async function expectCode(fn: () => Promise<unknown>, status: number, code: string) {
  await assert.rejects(
    fn,
    (err: unknown) => err instanceof ApiError && err.problem.status === status && err.problem.code === code,
  );
}

test("BUG-026 IT resend activation rejects ACTIVE and rate limits repeats", async () => {
  const it = await admin("it.samco");
  const staff = await it.listAdminUsers();
  const activeCrew = staff.items.find((u) => u.status === "ACTIVE" && u.roles.some((r) => r.role === "CREW"))!;
  await expectCode(() => it.resendStaffActivation(activeCrew.id), 409, "USER_NOT_PENDING");
  const first = await it.sendAdminPasswordResetLink(activeCrew.id);
  assert.equal(first.status, "ok");
  await expectCode(() => it.sendAdminPasswordResetLink(activeCrew.id), 429, "RATE_LIMITED");
});

test("BUG-036 Admin removes single center scope immediately", async () => {
  const server = createMockServer();
  const boss = createApiClient({ baseUrl: "http://mock.local", mode: "real", client: "admin", fetchImpl: server.fetch });
  const center = createApiClient({ baseUrl: "http://mock.local", mode: "real", client: "admin", fetchImpl: server.fetch });
  await adminLogin(boss, "admin1");
  await adminLogin(center, "ql.trungtam");
  const target = (await boss.listAdminUsers()).items.find((u) => u.username === "ql.trungtam")!;
  const updated = await boss.updateAdminUser(target.id, {
    full_name: target.full_name ?? "Quản lý Trung tâm",
    roles: [{ role: "MANAGER", scope: "CENTER_OPS" }],
  });
  assert.equal(updated.status, "ACTIVE");
  assert.deepEqual(updated.roles, [{ role: "MANAGER", scope: "CENTER_OPS" }]);
  await expectCode(() => center.listAdminComplaints(), 403, "FORBIDDEN");
});

test("BUG-056 passenger updates display name unless eKYC verified", async () => {
  const verified = await passenger({}, "0910000001");
  const me = await verified.getPassengerMe();
  assert.equal(me.ekyc_verified, true);
  await expectCode(() => verified.updatePassengerMe({ full_name: "Tên Khác Hẳn" }), 409, "NAME_LOCKED_BY_EKYC");

  const unverified = await passenger({}, "0910000004");
  const updated = await unverified.updatePassengerMe({ full_name: "  Đỗ   Nam Mới " });
  assert.equal(updated.full_name, "Đỗ Nam Mới");
});

test("BUG-072 changePassword validates, rate limits, and revokes old sessions", async () => {
  const server = createMockServer();
  const api = createApiClient({ baseUrl: "http://mock.local", mode: "real", client: "admin", fetchImpl: server.fetch });
  await adminLogin(api, "it.htx");

  await expectCode(
    () => api.changePassword("staff", { old_password: "old", new_password: "new-password-1" }),
    403,
    "FORBIDDEN",
  );
  await expectCode(
    () => api.changePassword("admin", { old_password: "same-password", new_password: "same-password" }),
    422,
    "PASSWORD_SAME_AS_OLD",
  );
  const changed = await api.changePassword("admin", { old_password: "old", new_password: "new-password-1" });
  assert.equal(changed.status, "ok");
  assert.equal(changed.relogin_required, true);
  assert.ok(changed.revoked_sessions >= 1);
  await expectCode(() => api.getAdminMe(), 401, "SESSION_REVOKED");

  // Re-login and verify 5 failed attempts trigger RATE_LIMITED
  const api2 = createApiClient({ baseUrl: "http://mock.local", mode: "real", client: "admin", fetchImpl: server.fetch });
  await adminLogin(api2, "it.htx");
  for (let i = 0; i < 5; i += 1) {
    await expectCode(
      () => api2.changePassword("admin", { old_password: "wrong-password", new_password: "new-password-2" }),
      400,
      "WRONG_OLD_PASSWORD",
    );
  }
  await expectCode(
    () => api2.changePassword("admin", { old_password: "new-password-1", new_password: "new-password-2" }),
    429,
    "RATE_LIMITED",
  );
});

test("BUG-080 counter lookup by QR validates QR and gates recent_trips", async () => {
  const counter = createApiClient({ baseUrl: "http://mock.local", mode: "mock", client: "counter" });
  const ch = await counter.createCounterDeviceChallenge("pub-key-counter-mock-00000000000000000");
  await counter.counterLogin({
    username: "thungan.samco",
    password: "x",
    public_key: "pub-key-counter-mock-00000000000000000",
    challenge_id: ch.challenge_id,
    signature: "sig-counter-mock-000000000000",
  });
  await expectCode(() => counter.lookupCounterCustomer({ reason: "TOPUP", qr: "BAD" }), 400, "QR_INVALID");
  await expectCode(() => counter.lookupCounterCustomer({ reason: "TOPUP", qr: "TB1:EXPIRED" }), 400, "QR_EXPIRED");
  await expectCode(() => counter.lookupCounterCustomer({ reason: "TOPUP", qr: "TB1:REVOKED" }), 400, "DEVICE_CERT_REVOKED");

  const ok = await counter.lookupCounterCustomer({ reason: "TOPUP", qr: "TB1:VALID-MOCK-QR" });
  assert.equal(ok.recent_trips, null);
  const complaint = await counter.lookupCounterCustomer({ reason: "COMPLAINT", qr: "TB1:VALID-MOCK-QR" });
  assert.ok(Array.isArray(complaint.recent_trips));
});
