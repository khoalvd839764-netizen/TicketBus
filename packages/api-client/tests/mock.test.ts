import assert from "node:assert/strict";
import test from "node:test";
import { admin, code, L, mk, passenger, pos, posProof, scanOne } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */
test("C1 mien ve thu cong Xanh 0d", async () => {
  const api = await pos();
  const r = await scanOne(api, "m1", { method: "MANUAL_FREE", manual_reason: "UNDER_AGE" });
  assert.deepEqual([r.result, r.fare_charged], ["GREEN", 0]);
});

test("C1 quet lai trong chuyen Vang, chuyen khac tinh moi", async () => {
  const api = await pos();
  const first = await scanOne(api, "a1");
  const again = await scanOne(api, "a2");
  assert.deepEqual([first.result, again.result, again.code, again.fare_charged], ["GREEN", "YELLOW", "ALREADY_SCANNED", 0]);
  assert.ok(again.previous_scanned_at);
  assert.equal((await scanOne(api, "a3", { trip_id: "trip-2" })).result, "GREEN");
});

test("C1 CCCD theo moc tuoi, the la, the khoa, QR cu", async () => {
  const api = await pos();
  const year = new Date().getFullYear();
  const young = await scanOne(api, "c1", { method: "CCCD", cccd_hash: "h1", birth_year: year - 30 });
  const old = await scanOne(api, "c2", { method: "CCCD", cccd_hash: "h2", birth_year: year - 67 });
  assert.deepEqual([young.result, young.code], ["RED", "AGE_NOT_ELIGIBLE"]);
  assert.deepEqual([old.result, old.fare_charged], ["GREEN", 0]);
  assert.equal((await scanOne(api, "n1", { method: "NFC", card_uid: "KHONG-CO" })).code, "UNKNOWN_CARD");
  assert.equal((await scanOne(api, "n2", { method: "NFC", card_uid: "NFC-SEED-LOCKED-001" })).code, "BLOCKED");
  const stale = L.mockQr("user-pax-ok", Date.now() - 100_000);
  assert.equal((await scanOne(api, "q1", { method: "QR", qr: stale })).code, "QR_EXPIRED");
});

test("C2 no va het tien chi chan QR NFC; offline ghi no", async () => {
  const api = (await pos({ mockScenario: "in_debt" })) as any;
  assert.equal((await scanOne(api, "d1")).code, "IN_DEBT");
  assert.equal((await scanOne(api, "d2", { method: "CASH", receipt_no: "1", cash_amount: 7000 })).result, "GREEN");
  assert.equal((await scanOne(api, "d3", { method: "CCCD", cccd_hash: "h", birth_year: 1950 })).result, "GREEN");
  assert.equal((await scanOne(api, "d4", { method: "MANUAL_FREE", manual_reason: "OTHER" })).result, "GREEN");
  api.mock.setScenario("insufficient_balance");
  assert.equal((await scanOne(api, "d5", { trip_id: "t5" })).code, "INSUFFICIENT_BALANCE");
  assert.equal((await scanOne(api, "d6", { trip_id: "t6", mode: "OFFLINE", pos_result: "GREEN" })).result, "GREEN");
});

test("C2 tre em: COMPANION bi chan khi no, CHILD_QR van len va ghi no", async () => {
  const api = await pos({ mockScenario: "in_debt" });
  const companion = await scanOne(api, "k1", { method: "COMPANION", companion_of_id: "x" });
  assert.equal(companion.code, "IN_DEBT");
  const alone = await scanOne(api, "k2", { method: "CHILD_QR", qr: "tre-1" });
  assert.deepEqual([alone.result, alone.fare_charged], ["GREEN", 3000]);
});

test("C4 moi endpoint tu choi vai tro khong co trong bang", async () => {
  const server = L.createMockServer();
  const names = ["admin1", "ql.trungtam", "ql.samco1", "it.samco"];
  // Mỗi người đăng nhập một nhóm khóa vai trò; tài khoản Trung tâm mẫu giữ cả hai phạm vi
  const roles = [["ADMIN"], ["MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"], ["MANAGER:COMPANY"], ["IT"]];
  const bearers: string[] = [];
  for (const name of names) {
    let token = "";
    await admin(name, { mockServer: server, onTokensUpdated: (t: any) => (token = t.access_token) } as any);
    bearers.push(token);
  }
  for (const route of L.MOCK_ROUTES.filter((r: any) => r.pattern.startsWith("/api/v1/admin/") && r.roles.length)) {
    for (const [i, role] of roles.entries()) {
      if (role.some((key) => route.roles.includes(key))) continue;
      const res = await server.fetch(`http://mock.local${route.pattern.replace(/\{\w+\}/g, "x")}`, {
        method: route.method,
        headers: { Authorization: `Bearer ${bearers[i]}` },
      });
      assert.equal(res.status, 403, `${role} ${route.method} ${route.pattern}`);
    }
  }
});

test("C2 trang chu va lich su khop tinh huong no", async () => {
  const api = await passenger({ mockScenario: "in_debt" });
  const home = await api.getPassengerHome();
  assert.equal(home.debt?.amount, 6000);
  const txs = await api.listWalletTransactions();
  assert.ok(txs.items.some((t) => t.type === "DEBT"));
  const trips = await api.listPassengerTrips();
  assert.ok(trips.items.some((t) => t.status === "DEBT" && t.id === home.debt?.latest?.scan_id));
  const low = await passenger({ mockScenario: "insufficient_balance" });
  assert.ok((await low.getPassengerHome()).low_balance);
});

test("C3 tuyen 150 bac cao nhat, tien ket ca theo ve le", async () => {
  const api = await pos();
  assert.equal((await api.getPublicRoute("route-150")).listed_fare, 15000);
  const shift = await api.openPosShift({ assignment_id: "assign-002", device_time: Date.now() });
  const r = await scanOne(api, "s1", { shift_id: shift.id });
  assert.deepEqual([r.fare_charged, r.is_max_fare, r.exit_methods], [15000, true, ["APP", "READER"]]);
  await scanOne(api, "s2", { shift_id: shift.id, method: "CASH", receipt_no: "150-1", cash_amount: 15000 });
  await scanOne(api, "s3", { shift_id: shift.id, method: "CASH", receipt_no: "150-2", cash_amount: 15000 });
  const sum = await api.closePosShift(shift.id, { last_seq: 3, pending_count: 0 });
  assert.equal(sum.cash_to_hand_in, 30000);
  assert.equal(sum.counts.CASH, 2);
});

test("C4 vai tro va don vi theo seed", async () => {
  for (const [name, role, company] of [
    ["admin2", "ADMIN", null],
    ["ql.trungtam", "MANAGER", null],
    ["ql.samco2", "MANAGER", "comp-samco"],
    ["it.htx", "IT", "comp-htx"],
  ] as const) {
    const me = await (await admin(name)).getAdminMe();
    assert.equal(me.session.roles[0].role, role, name);
    assert.equal(me.company?.id ?? null, company, name);
  }
  await assert.rejects(() => mk("admin").staffLogin("admin", "soatve.08", "x"), code("CLIENT_ROLE_MISMATCH"));
  await assert.rejects(async () => {
    const p = mk("pos");
    await p.posLogin({ username: "admin1", password: "x", device: await posProof(p) });
  }, code("CLIENT_ROLE_MISMATCH"));
  await assert.rejects(() => mk("admin").staffLogin("admin", "khoa.samco", "x"), code("ACCOUNT_NOT_ACTIVE"));
  await assert.rejects(() => mk("admin").staffLogin("admin", "khong.co", "x"), code("INVALID_CREDENTIALS"));
  const crew = await (await pos({}, "soatve.19")).getCurrentPosShift();
  assert.equal(crew.shift, null);
});

test("tong quan Admin: compare thu qua vi, top_routes khong lo so khach/phan tram", async () => {
  const adminDash = await (await admin("admin1")).getDashboard();
  assert.ok(adminDash.as_of);
  assert.ok(adminDash.compare);
  assert.equal(typeof adminDash.compare.wallet_today, "number");
  assert.equal(typeof adminDash.compare.wallet_prev_week, "number");
  assert.ok(adminDash.rides_by_hour.length > 2);
  assert.ok(Array.isArray(adminDash.top_routes));
  assert.ok(adminDash.top_routes.length >= 1 && adminDash.top_routes.length <= 5);
  for (const r of adminDash.top_routes) {
    assert.ok(r.rides > 0);
    assert.ok(["LOW", "MEDIUM", "HIGH", "UNKNOWN"].includes(r.crowding));
    assert.equal("occupancy_pct" in r, false);
    assert.equal("onboard" in r, false);
  }

  const companyDash = await (await admin("ql.samco1")).getDashboard();
  assert.equal(companyDash.top_routes, null);
});

test("bao cao R4/R5: xuat xlsx dung route tinh va loc thu ho tai quay theo don vi", async () => {
  const a = await admin("admin1");
  const q = { from_date: "2026-12-01", to_date: "2026-12-27" };
  for (const blob of [
    await a.downloadScheduleAdherenceReport(q),
    await a.downloadOfflineSyncReport(q),
    await a.downloadCounterCollectionsReport(q),
  ]) {
    assert.equal(blob.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    assert.ok((await blob.text()).startsWith("PK mock"));
  }
  const allCc = await a.getCounterCollectionsReport(q);
  assert.ok(allCc.items.length >= 2);
  const compCc = await (await admin("ql.samco1")).getCounterCollectionsReport(q);
  assert.ok(compCc.items.length >= 1);
  assert.ok(compCc.items.every((r) => r.company_id === "comp-samco"));
});

test("C4 pham vi don vi, 403 sai vai tro, loc that", async () => {
  const it = await admin("it.samco");
  const users = await it.listAdminUsers();
  assert.ok(users.items.length > 0 && users.items.every((u) => u.company_id === "comp-samco"));
  const htx = (await (await admin("it.htx")).listAdminUsers()).items[0];
  await assert.rejects(() => it.getAdminUser(htx.id), code("NOT_FOUND"));
  await assert.rejects(() => it.listBlockedItems(), code("FORBIDDEN"));
  await assert.rejects(() => mk("admin").listAdminUsers(), code("MISSING_TOKEN"));
  const q = await it.listAdminUsers({ q: "Quân" });
  assert.deepEqual(q.items.map((u) => u.username), ["soatve.08"]);
  assert.ok((await it.listAdminUsers({ status: "LOCKED" })).items.every((u) => u.status === "LOCKED"));
  const readers = await it.listAdminDevices({ kind: "EXIT_READER" });
  assert.ok(readers.items.length > 0 && readers.items.every((d) => d.kind === "EXIT_READER"));
});

test("C5 bao cao co dong va tong khop", async () => {
  const api = await admin("ql.trungtam");
  for (const kind of ["revenue", "debt", "reconciliation", "offline"] as const) {
    const rep = (await api.getReport(kind, { from: "2026-01-01", to: "2026-12-31", group_by: "company" })) as any;
    assert.ok(rep.rows.length >= 2, kind);
    for (const key of Object.keys(rep.totals)) {
      if (key === "offline_ratio") continue;
      assert.equal(rep.totals[key], rep.rows.reduce((s: number, r: any) => s + r[key], 0), `${kind}.${key}`);
      assert.ok(rep.rows.every((r: any) => typeof r[key] === "number"), `${kind}.${key}`);
    }
  }
});

test("C5 tu xu ly lech bi chan, quan ly thu hai xu ly duoc", async () => {
  const server = L.createMockServer();
  const m1 = (await admin("ql.samco1", { mockServer: server } as any)) as any;
  const m2 = (await admin("ql.samco2", { mockServer: server } as any)) as any;
  const id = (await m1.listAdminShifts({ status: "CLOSED" })).items[0].id;
  const settled = await m1.receiveAdminShiftCash(id, { received_cash: 1000 });
  assert.equal(settled.can_resolve, false);
  const body = { resolution: "MISCOUNT", reason: "dem lai" } as const;
  await assert.rejects(() => m1.resolveAdminShift(id, body), code("SELF_RESOLVE_FORBIDDEN"));
  const seen = (await m2.listAdminShifts({ status: "DISCREPANCY" })).items.find((s: any) => s.id === id);
  assert.equal(seen.can_resolve, true);
  assert.equal((await m2.resolveAdminShift(id, body)).resolved_by_name, "Quản lý SaigonBus 2");
});

test("C5 nap duoi muc toi thieu va lenh nap dieu khien duoc", async () => {
  const api = (await passenger()) as any;
  await assert.rejects(() => api.createTopupOrder({ amount: 5000, gateway: "MOMO" }, "k0"), code("INVALID_AMOUNT"));
  const before = (await api.getPassengerHome()).balance;
  api.mock.setTopupOutcome("HOLD");
  const o = await api.createTopupOrder({ amount: 20000, gateway: "VNPAY" }, "k1");
  assert.equal((await api.getTopupOrder(o.id)).status, "PENDING");
  api.mock.settleTopup(o.id, "FAILED");
  assert.equal((await api.getTopupOrder(o.id)).status, "FAILED");
  assert.equal((await api.getPassengerHome()).balance, before);
});

test("C6 chua duoc phan ca", async () => {
  const api = mk("pos", { mockScenario: "not_assigned" });
  await api.staffLogin("pos", "soatve.08", "x");
  assert.deepEqual((await api.listPosShiftAssignments()).items, []);
  await assert.rejects(async () => api.posLogin({ username: "soatve.08", password: "x", device: await posProof(api, "moi") }), code("NO_SHIFT_TODAY"));
});

test("C8 ngay gio tinh theo hien tai", async () => {
  const api = await pos();
  const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
  const items = (await api.listPosShiftAssignments()).items;
  assert.ok(items[0].start_at.startsWith(today), items[0].start_at);
  const real = Date.now;
  Date.now = () => real() + 40 * 24 * 3600 * 1000;
  try {
    const later = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10);
    const p = await pos();
    assert.ok((await p.listPosShiftAssignments()).items[0].start_at.startsWith(later));
  } finally {
    Date.now = real;
  }
});

test("C9 POST ma khong ton tai tra 404", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const center = (await admin("ql.trungtam", opt)) as any;
  const mgr = (await admin("ql.samco1", opt)) as any;
  const it = (await admin("it.samco", opt)) as any;
  const r = { reason: "x" };
  for (const run of [
    () => it.lockAdminUser("none", r),
    () => it.offboardAdminUser("none", r),
    () => it.getAdminOffboardCheck("none"),
    () => it.revokeAdminSession("none", r),
    () => it.revokeAdminDevice("none", r),
    () => center.lockAdminCard("none", r),
    () => center.getAdminCard("none"),
    () => center.getReviewFlag("none"),
    () => mgr.confirmAdminPhoneChange("none"),
    () => mgr.cancelAdminAssignment("none"),
    () => mgr.forceCloseAdminShift("none", { reason_code: "OTHER", note: "x", confirm_recent_contact: true }),
    () => mgr.createAdminAssignment({ user_id: "none", role: "CREW", pos_holder: true, start_at: "x", end_at: "y" }),
    () => mgr.receiveAdminShiftCash("none", { received_cash: 1 }),
  ]) {
    await assert.rejects(run, code("NOT_FOUND"), String(run));
  }
  const p = await pos();
  await assert.rejects(() => p.openPosShift({ assignment_id: "none", device_time: 0 }), code("ASSIGNMENT_NOT_FOUND"));
  await assert.rejects(() => p.closePosShift("none", { last_seq: 0, pending_count: 0 }), code("NOT_FOUND"));
});

test("Giu: force-close, dashboard, counts khong lo so tien ca cho nop", async () => {
  const mgr = (await admin("ql.samco1")) as any;
  const open = (await mgr.listAdminShifts({ status: "OPEN" })).items[0];
  await assert.rejects(() => mgr.forceCloseAdminShift(open.id, { reason_code: "OTHER", note: "x" }), code("DEVICE_RECENTLY_SEEN"));
  const closed = await mgr.forceCloseAdminShift(open.id, { reason_code: "OTHER", note: "x", confirm_recent_contact: true });
  const text = JSON.stringify([closed, await mgr.getAdminShiftCounts(), await mgr.getDashboard()]);
  for (const k of ["expected_cash", "cash_collected", "cash_to_hand_in", "ticket_count"]) assert.equal(text.includes(k), false, k);
});

test("API cu cua ba app van chay", async () => {
  const web = mk("admin");
  await web.health();
  const first = (await web.staffLogin("admin", "admin1", "x")) as any;
  const done = (await web.staffLogin("admin", "admin1", "x", first.dev_otp, first.challenge_id)) as any;
  assert.ok(done.session.roles.length);
  const app = mk("pos");
  const res = (await app.staffLogin("pos", "soatve.08", "x")) as any;
  assert.equal(res.session.full_name, "Nguyễn Minh Quân");
  await mk("passenger").requestPassengerOtp("0910000001");
});

test("C3 so chuyen va chuyen dang chay tinh tu su kien", async () => {
  const api = await pos();
  const shift = await api.openPosShift({ assignment_id: "assign-001", device_time: Date.now() });
  const event = (id: string, extra: Record<string, unknown>) => ({
    payload: JSON.stringify({ event_id: id, seq: 1, shift_id: shift.id, trip_id: "t-1", occurred_at: Date.now(), ...extra }),
    prev_hmac: null,
    hmac: "aG1hYw==",
  });
  await api.syncPosEvents([event("start-1", { kind: "TRIP_START", direction: "OUT" })]);
  assert.equal((await api.getCurrentPosShift()).open_trip?.id, "t-1");
  await api.syncPosEvents([event("end-1", { kind: "TRIP_END", incident: false, auto_closed: false })]);
  assert.equal((await api.getCurrentPosShift()).open_trip, null);
  assert.equal((await api.closePosShift(shift.id, { last_seq: 2, pending_count: 0 })).trip_count, 1);
});

test("nap ho the nguoi than: tien vao vi chu the, khoa tach khoi vi minh, the la bi 404", async () => {
  const api = (await passenger()) as any;
  const [card] = (await api.listPassengerCards()).managed;
  const before = await api.getPassengerHome();
  const own = await api.createTopupOrder({ amount: 50000, gateway: "MOMO" }, "same-key");
  const relative = await api.createTopupOrder({ amount: 50000, gateway: "MOMO", card_id: card.id }, "same-key");
  assert.notEqual(relative.id, own.id);
  assert.equal((await api.getTopupOrder(relative.id)).status, "SUCCEEDED");
  assert.equal((await api.listPassengerCards()).managed[0].balance, card.balance + 50000);
  assert.equal((await api.getPassengerHome()).balance, before.balance);
  await assert.rejects(() => api.createTopupOrder({ amount: 50000, gateway: "MOMO", card_id: "card-la" }, "k2"), code("NOT_FOUND"));
});

test("mock duyet thay doi tuyen: chi dung toi co tat khan cap khi yeu cau co gui, khoa chinh sach dung", async () => {
  const server = L.createMockServer();
  const center = await admin("ql.trungtam", { mockServer: server } as any);
  const boss = await admin("admin1", { mockServer: server } as any);
  const meta = await center.getChangeRequestMeta();
  assert.ok(meta.policies.some((p: any) => p.key === "STUDENT_PERCENT"));
  const flag = async () => (await center.getChangeRequestMeta()).routes.find((r: any) => r.id === "route-150")!.exit_methods_suspended;
  await center.suspendRouteExitMethods("route-150", ["APP"], "kiem");
  const change = async (after: Record<string, unknown>) => {
    const cr = await center.createChangeRequest({ kind: "ROUTE", target_key: "route:route-150", after, reason: "x", effective_from: "2027-01-01", submit: false });
    await center.submitChangeRequest(cr.id);
    assert.equal((cr.before as any).exit_methods_suspended, "APP");
    await boss.approveChangeRequest(cr.id);
  };
  await change({ fare_mode: "STOP_COUNT" });
  assert.equal(await flag(), "APP");
  await change({ exit_methods_suspended: "" });
  assert.equal(await flag(), null);
});

test("mock m2 handlers tra du lieu truc tiep, khong boc {status, body}, meta co subsidized va pending", async () => {
  const pax = (await passenger()) as any;
  const notifs = await pax.listPassengerNotifications();
  assert.ok(Array.isArray(notifs.items));
  assert.equal("status" in notifs && "body" in notifs, false);
  const crowd = await pax.getRouteCrowding("route-150");
  assert.equal(crowd.route_id, "route-150");
  const opts = await pax.getPassOptions();
  assert.ok(Array.isArray(opts.items) && opts.items.length > 0);
  const center = await admin("ql.trungtam");
  const meta = await center.getChangeRequestMeta();
  assert.ok(meta.routes.every((r: any) => typeof r.subsidized === "boolean"));
  assert.ok(Array.isArray(meta.pending));
});

test("Don vi van tai: don vi nao trong danh sach cung mo duoc ho so, ten khop nhau", async () => {
  const a = await admin("admin1");
  const { items } = await a.listCompaniesBe10();
  assert.ok(items.length >= 2);
  for (const c of items) {
    const d = await a.getCompanyDetail(c.id);
    assert.deepEqual([d.name, d.business_code, d.status], [c.name, c.business_code, c.status]);
  }
});
