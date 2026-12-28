import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ApiError, type PosShift, type ScanSubject, type SignedEvent, type SyncResponse } from "@ticketbus/api-client";
import { EventChain } from "./chain";
import { CircuitBreaker } from "./circuitBreaker";
import { isOsOffline, probeHealth } from "./connectivity";
import { setLong, type KV } from "./kv";
import { drainQueue, retryDelayMs } from "./revokedSync";
import { submitScan, type ScanDeps } from "./scanFlow";
import { PosSqliteStore } from "./sqliteStore";
import { testDb } from "./testDb";

const KEY = Buffer.alloc(32, 1).toString("base64");
const newFile = () => join(mkdtempSync(join(tmpdir(), "tb-off-")), "pos.db");

function memory(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v), del: async (k) => void data.delete(k) };
}

const shift = (id = "s1"): PosShift => ({
  id,
  status: "OPEN",
  opened_at: "2026-12-23T01:00:00.000Z",
  clock_offset_ms: 500,
  assignment: {
    id: "as-1",
    route: { id: "r1", ref: "01", name: "Bến Thành" },
    fare_mode: "FLAT",
    vehicle_plate: "51B-123.45",
    has_exit_reader: false,
    duty: "ATTENDANT",
    start_at: "2026-12-23T01:00:00.000Z",
    end_at: "2026-12-23T09:00:00.000Z",
    planned_trip_count: null,
  },
});

type Judge = (p: Record<string, any>) => { result: "GREEN" | "RED" | "YELLOW"; code: string };
const reply =
  (judge: Judge = () => ({ result: "GREEN", code: "OK" })) =>
  (events: SignedEvent[]): SyncResponse => ({
    acks: events.map((e) => {
      const p = JSON.parse(e.payload);
      const scan = p.kind === "SCAN" ? { event_id: p.event_id, method: p.method, ...judge(p) } : null;
      return { event_id: p.event_id, status: "ACCEPTED", scan: scan as never, reject_code: null };
    }),
  });

async function rig(opts: { file?: string; send?: (e: SignedEvent[]) => Promise<SyncResponse>; user?: string } = {}) {
  const store = new PosSqliteStore(await testDb(opts.file ?? ":memory:"));
  const chain = new EventChain({ store, send: opts.send ?? (async (e) => reply()(e)) });
  await chain.load();
  await chain.bind(opts.user ?? "A", KEY);
  return { store, chain };
}

let n = 0;
const id = () => `ev-${++n}`;

async function startShift(store: PosSqliteStore, chain: EventChain, user = "A", shiftId = "s1") {
  await store.saveShift(shift(shiftId), user, true);
  await chain.append({ event_id: id(), kind: "TRIP_START", trip_id: `${shiftId}-t1`, direction: "OUT", shift_id: shiftId });
}

function deps(store: PosSqliteStore, chain: EventChain, over: Partial<ScanDeps> = {}): ScanDeps {
  return {
    store,
    chain,
    shift: shift(),
    trip: { id: "s1-t1", direction: "OUT", startedAt: "", stopIndex: 0, adjusted: false, count: 0, subjects: {} },
    ref: null,
    offline: false,
    gps: null,
    newId: id,
    flush: () => chain.flush(),
    onNetFailure: () => {},
    showAfterMs: 20,
    bgTimeoutMs: 200,
    ...over,
  };
}

const card: ScanSubject = { method: "NFC", card_uid: "CARD1" };
const later = <T>(v: T, ms: number) => new Promise<T>((r) => setTimeout(() => r(v), ms));

// ---------- 2. Mở lại app khi mất mạng ----------

test("tắt hẳn app rồi mở lại: còn ca, chuyến, trạm, số lượt, tiền, đã quẹt, bán dở", async () => {
  const file = newFile();
  const a = await rig({ file });
  await startShift(a.store, a.chain);
  await submitScan(deps(a.store, a.chain, { offline: true }), card);
  await submitScan(deps(a.store, a.chain, { offline: true }), { method: "CASH", receipt_no: "01-0001", cash_amount: 7000 });
  await a.store.setTripStop("s1-t1", 3, true);
  const sale = { tripId: "s1-t1", qty: 2, price: 7000, given: null, items: [] };
  await a.store.saveSale("s1", sale);
  const before = await a.store.buildShiftLog("s1");

  const b = await rig({ file });
  const saved = await b.store.getShift();
  assert.equal(saved?.userId, "A");
  assert.deepEqual(saved?.shift, shift());
  const log = await b.store.buildShiftLog("s1");
  assert.deepEqual(log, before);
  assert.equal(log.cash, 7000);
  assert.equal(log.trips, 1);
  assert.equal(log.trip?.count, 2);
  assert.equal(log.trip?.stopIndex, 3);
  assert.equal(log.trip?.adjusted, true);
  assert.equal(Object.keys(log.trip!.subjects).length, 1);
  assert.deepEqual(log.sale, sale);
  assert.equal((await submitScan(deps(b.store, b.chain, { offline: true }), card)).color, "YELLOW");
});

test("tắt app giữa lúc ghi sự kiện và ghi sổ: số dựng từ events không lệch; kết chuyến nằm cùng giao dịch", async () => {
  const { store, chain } = await rig();
  await startShift(store, chain);
  await chain.append({ event_id: id(), kind: "SCAN", method: "CASH", trip_id: "s1-t1", tap: "ON", pos_result: "GREEN", cash_amount: 5000, shift_id: "s1" });
  assert.equal((await store.buildShiftLog("s1")).cash, 5000);
  await chain.append({ event_id: id(), kind: "TRIP_END", trip_id: "s1-t1", shift_id: "s1", incident: false });
  const log = await store.buildShiftLog("s1");
  assert.equal(log.trip, null);
  assert.equal(log.trips, 1);
});

test("dữ liệu tham chiếu nạp lại được từ SQLite", async () => {
  const file = newFile();
  const a = await rig({ file });
  await a.store.applyReferenceItem({
    kind: "ROUTE",
    version: 1,
    data: {
      id: "r1", ref: "01", name: "x", fare_mode: "FLAT", exit_methods: ["APP"], ticket_price: 7000,
      stops: [{ direction: "OUT", seq: 1, stop_id: "p1", name: "Trạm 1", lat: 10, lng: 106 }],
    },
  } as never);
  await a.store.applyReferenceItem({ kind: "BLACKLIST", version: 2, data: { full: true, upserts: [{ target_type: "CARD", match_key: "CARD1", reason: "DEBT", child_qr_version: null }], removals: [] } } as never);
  await a.store.applyReferenceItem({ kind: "REVOKED_CERTS", version: 1, data: [{ device_id: "d1", revoked_at: "2026-12-01T00:00:00.000Z" }] } as never);
  await a.store.applyReferenceItem({ kind: "SERVER_KEYS", version: 1, data: [{ key_id: "k1", public_key: "AAAA", valid_to: null }] } as never);
  await a.store.applyReferenceItem({ kind: "POLICY", version: 1, data: { ELDERLY_MIN_AGE: "60" } } as never);

  const ref = await (await rig({ file })).store.loadRefBundle(shift().assignment);
  assert.equal(ref?.ticketPrice, 7000);
  assert.deepEqual(ref?.stops.OUT.map((s) => s.name), ["Trạm 1"]);
  assert.equal(ref?.policy?.ELDERLY_MIN_AGE, "60");
  assert.equal(ref?.blacklist?.length, 1);
  assert.equal(ref?.revokedCerts?.[0].device_id, "d1");
  assert.equal(ref?.serverKeys?.[0].key_id, "k1");
});

async function legacyKv(user = "A") {
  const kv = memory();
  const events: Array<Record<string, unknown>> = [
    { event_id: "old-2", seq: 2, kind: "SCAN", trip_id: "t-old", method: "CASH", tap: "ON", pos_result: "GREEN", cash_amount: 7000, shift_id: "s1", occurred_at: 2000, note: "x".repeat(900) },
    { event_id: "old-3", seq: 3, kind: "SCAN", trip_id: "t-old", method: "NFC", tap: "ON", pos_result: null, shift_id: "s1", occurred_at: 3000 },
  ];
  let prev: string | null = "p1=";
  for (const p of events) {
    const payload = JSON.stringify(p);
    const hmac: string = createHmac("sha256", Buffer.from(KEY, "base64")).update((prev ?? "") + payload).digest("base64");
    // Bản cũ chia khúc giá trị dài
    await setLong(kv, `tb_pos_q_${p.seq}`, JSON.stringify({ seq: p.seq, eventId: p.event_id, userId: user, at: p.occurred_at, signed: { payload, prev_hmac: prev, hmac } }));
    prev = hmac;
  }
  await setLong(kv, "tb_pos_chain", JSON.stringify({ keyTag: "t", seq: 3, lastHmac: prev, head: 2 }));
  await setLong(kv, "tb_pos_shift", JSON.stringify({ userId: user, shift: shift() }));
  await setLong(
    kv,
    "tb_pos_shiftlog",
    JSON.stringify({
      shiftId: "s1", complete: true, cash: 21000, counts: { CASH: 3, NFC: 1 }, trips: 2,
      trip: { id: "t-old", direction: "BACK", startedAt: "2026-12-23T02:00:00.000Z", stopIndex: 4, adjusted: true, count: 2, subjects: { abc: 1 } },
      unconfirmed: { "old-2": { method: "CASH", cash: 7000, tripId: "t-old" }, "old-3": { method: "NFC", cash: 0, tripId: "t-old" } },
      sale: { tripId: "t-old", qty: 3, price: 7000, given: null, items: [] },
    }),
  );
  return kv;
}

test("di trú từ secure-store: chạy khi chưa đăng nhập, giữ đúng chủ và sổ ca, một lần duy nhất", async () => {
  const kv = await legacyKv("A");
  const store = new PosSqliteStore(await testDb());
  await store.migrateFromSecureStore(kv);
  assert.equal(kv.data.size, 0, "khóa cũ phải xóa hết sau commit");
  assert.equal((await store.getShift())?.userId, "A");
  assert.deepEqual((await store.getQueuedEvents(10)).map((e) => [e.event_id, e.user_id]), [["old-2", "A"], ["old-3", "A"]]);
  const log = await store.buildShiftLog("s1");
  assert.equal(log.cash, 21000);
  assert.equal(log.trips, 2);
  assert.equal(log.trip?.count, 2);
  assert.equal(log.trip?.stopIndex, 4);
  assert.equal(log.sale?.qty, 3);

  const chain = new EventChain({ store, send: async (e) => reply()(e) });
  await chain.load();
  await chain.bind("A", KEY);
  assert.equal((await chain.flush()).ok, true);
  const after = await store.buildShiftLog("s1");
  assert.deepEqual([after.cash, after.trip?.count, after.counts.CASH], [21000, 2, 3], "server nhận thì không đếm hai lần");
});

test("di trú bị tắt giữa chừng thì chạy lại không mất, không trùng", async () => {
  const kv = await legacyKv("A");
  const store = new PosSqliteStore(await testDb());
  const del = kv.del;
  kv.del = async () => {
    throw new Error("tắt app");
  };
  await assert.rejects(() => store.migrateFromSecureStore(kv));
  kv.del = del;
  await store.migrateFromSecureStore(kv);
  assert.equal(await store.countQueuedEvents(), 2);
  assert.equal((await store.buildShiftLog("s1")).cash, 21000);
  assert.equal(kv.data.size, 0);
});

test("đọc secure-store lỗi thì báo lỗi, không coi như đã di trú", async () => {
  const kv = await legacyKv("A");
  const store = new PosSqliteStore(await testDb());
  const get = kv.get;
  kv.get = async (k) => {
    if (k.startsWith("tb_pos_q_")) throw new Error("Keystore bận");
    return get(k);
  };
  await assert.rejects(() => store.migrateFromSecureStore(kv));
  kv.get = get;
  await store.migrateFromSecureStore(kv);
  assert.equal(await store.countQueuedEvents(), 2);
});

// ---------- 3. Hàng đợi theo người ----------

test("lượt của A không thành của B; A đăng nhập lại thì gửi tiếp", async () => {
  const file = newFile();
  const sent: string[] = [];
  const send = async (e: SignedEvent[]) => (sent.push(...e.map((x) => JSON.parse(x.payload).event_id)), reply()(e));
  const a = await rig({ file, send, user: "A" });
  await a.chain.append({ event_id: "of-a", kind: "TRIP_START", trip_id: "ta", direction: "OUT", shift_id: "sa" });

  const b = await rig({ file, send, user: "B" });
  assert.equal(b.chain.pending().length, 0);
  assert.equal(b.chain.pendingAll(), 1);
  await b.chain.flush();
  assert.deepEqual(sent, []);

  const again = await rig({ file, send, user: "A" });
  assert.equal(again.chain.pending().length, 1);
  await again.chain.flush();
  assert.deepEqual(sent, ["of-a"]);
});

test("chưa đăng nhập thì không có lượt nào là của mình", async () => {
  const { store, chain } = await rig();
  await chain.append({ event_id: "x", kind: "TRIP_START", trip_id: "t", direction: "OUT", shift_id: "s1" });
  chain.unbind();
  assert.equal(chain.pending().length, 0);
  assert.equal(chain.pendingAll(), 1);
  assert.equal(await store.countQueuedEvents(), 1);
});

// ---------- 4. Cầu dao ----------

test("gửi thành công khi đang Offline không đóng cầu dao; 2 health check nhanh mới đóng", async () => {
  const cb = new CircuitBreaker();
  cb.onOsOffline();
  cb.onSuccess();
  assert.equal(cb.isOffline, true);
  let calls = 0;
  await probeHealth({ breaker: cb, health: async () => ++calls, gapMs: 0 });
  assert.equal(calls, 2);
  assert.equal(cb.isOffline, false);
});

test("isOsOffline nhận biết tắt Wi-Fi/4G và type NONE", () => {
  assert.equal(isOsOffline({ isConnected: false }), true);
  assert.equal(isOsOffline({ isConnected: true, type: "NONE" }), true);
  assert.equal(isOsOffline({ isConnected: true, type: "WIFI" }), false);
  assert.equal(isOsOffline({ isConnected: null, type: "UNKNOWN" }), false);
});

test("isTripExpired và tự đóng chuyến giữ nguyên chuỗi seq/HMAC khi offline", async () => {
  const { isTripExpired, TRIP_AUTO_CLOSE_MS } = await import("./shiftLog");
  const t0 = Date.parse("2026-12-28T06:00:00.000Z");
  const trip = { startedAt: new Date(t0).toISOString() };
  assert.equal(isTripExpired(trip, t0 + TRIP_AUTO_CLOSE_MS - 1), false);
  assert.equal(isTripExpired(trip, t0 + TRIP_AUTO_CLOSE_MS), true);
  assert.equal(isTripExpired(trip, t0 + TRIP_AUTO_CLOSE_MS + 60_000), true);
  assert.equal(isTripExpired(null, t0 + TRIP_AUTO_CLOSE_MS), false);
  assert.equal(isTripExpired({ startedAt: "invalid" }, t0 + TRIP_AUTO_CLOSE_MS), false);

  const { store, chain } = await rig();
  const s = shift("s-auto");
  await store.saveShift(s, "u1", true);
  const startEv = await chain.append({ event_id: "start-auto", kind: "TRIP_START", trip_id: "t-auto", direction: "OUT", shift_id: s.id }, t0);
  const endEv = await chain.append(
    { event_id: "end-auto", kind: "TRIP_END", trip_id: "t-auto", incident: false, auto_closed: true, shift_id: s.id },
    t0 + TRIP_AUTO_CLOSE_MS,
  );
  assert.equal(endEv.seq, startEv.seq + 1);
  assert.equal(endEv.signed.prev_hmac, startEv.signed.hmac);
  const payload = JSON.parse(endEv.signed.payload);
  assert.equal(payload.kind, "TRIP_END");
  assert.equal(payload.auto_closed, true);
  assert.equal(payload.incident, false);
  assert.equal((await store.buildShiftLog(s.id)).trip, null);
});

test("health check ngay khi có mạng lại mà lỗi thì vẫn Offline", async () => {
  const cb = new CircuitBreaker();
  cb.onOsOffline();
  await probeHealth({ breaker: cb, health: async () => Promise.reject(new Error("x")), gapMs: 0 });
  assert.equal(cb.isOffline, true);
});

// ---------- 6. Đã hiện Xanh, server trả Đỏ ----------

const slowRed =
  (code: string, ms = 60) =>
  async (e: SignedEvent[]) =>
    later(reply((p) => (p.mode === "ONLINE" ? { result: "RED", code } : { result: "GREEN", code: "OK" }))(e), ms);

for (const code of ["INSUFFICIENT_BALANCE", "IN_DEBT"]) {
  test(`đã hiện Xanh rồi server trả ${code}: ghi một lượt bù PENDING, sổ ca không đếm hai lần`, async () => {
    const sent: Array<Record<string, any>> = [];
    const send = async (e: SignedEvent[]) => {
      sent.push(...e.map((x) => JSON.parse(x.payload)));
      return slowRed(code)(e);
    };
    const { store, chain } = await rig({ send });
    await startShift(store, chain);
    await chain.flush();
    sent.length = 0;
    const out = await submitScan(deps(store, chain), card);
    assert.equal(out.color, "GREEN");
    await chain.flush();
    const [first, extra] = sent;
    assert.equal(sent.length, 2);
    assert.notEqual(extra.event_id, first.event_id);
    assert.ok(extra.seq > first.seq);
    assert.deepEqual(
      [extra.kind, extra.mode, extra.pos_result, extra.card_uid, extra.trip_id, extra.occurred_at],
      ["SCAN", "PENDING", "GREEN", "CARD1", first.trip_id, first.occurred_at],
    );
    const log = await store.buildShiftLog("s1");
    assert.deepEqual([log.trip?.count, log.counts.NFC], [1, 1]);
    // ack trùng không sinh bù lần hai
    await store.ackEvent(first.event_id, { event_id: first.event_id, status: "DUPLICATE", scan: { result: "RED", code } as never, reject_code: null }, { newId: id, hmacKey: KEY });
    assert.equal(await store.countQueuedEvents(), 0);
  });
}

test("chưa hiện Xanh thì không bù", async () => {
  const sent: string[] = [];
  const { store, chain } = await rig({ send: async (e) => (sent.push(...e.map((x) => x.payload)), slowRed("INSUFFICIENT_BALANCE", 0)(e)) });
  await startShift(store, chain);
  await chain.flush();
  sent.length = 0;
  const out = await submitScan(deps(store, chain, { showAfterMs: 500 }), card);
  assert.equal(out.color, "RED");
  await chain.flush();
  assert.equal(sent.length, 1);
  assert.equal((await store.buildShiftLog("s1")).trip?.count, 0);
});

test("đã hiện Xanh sống sót khi tắt app: mở lại nhận Đỏ vẫn bù", async () => {
  const file = newFile();
  const a = await rig({ file, send: () => new Promise<never>(() => {}) });
  await a.store.saveShift(shift(), "A", true);
  assert.equal((await submitScan(deps(a.store, a.chain), card)).color, "GREEN");

  const sent: Array<Record<string, any>> = [];
  const b = await rig({ file, send: async (e) => (sent.push(...e.map((x) => JSON.parse(x.payload))), slowRed("IN_DEBT", 0)(e)) });
  await b.chain.flush();
  assert.deepEqual(sent.map((p) => p.mode), ["ONLINE", "PENDING"]);
});

// ---------- 7, 11 ----------

test("quẹt lại lượt ONLINE (chưa trả lời hoặc server cho Xanh) thì Vàng", async () => {
  for (const send of [() => new Promise<never>(() => {}), async (e: SignedEvent[]) => reply()(e)]) {
    const { store, chain } = await rig({ send });
    await store.saveShift(shift(), "A", true);
    await submitScan(deps(store, chain), card);
    assert.equal(await store.hasDuplicateInTrip("s1-t1", (await store.getQueuedEvents(1))[0]?.subject_key ?? (await store.anySubjectKey("s1-t1"))!), true);
    assert.equal((await submitScan(deps(store, chain), card)).color, "YELLOW");
  }
});

test("gỡ chặn: chỉ SQLite quyết định, bản trong bộ nhớ cũ không còn chặn", async () => {
  const { store, chain } = await rig();
  await store.saveShift(shift(), "A", true);
  const stale = { blacklist: [{ target_type: "CARD", match_key: "CARD1", reason: "LOCKED", child_qr_version: null }], policy: null, stops: { OUT: [], BACK: [] } };
  const out = await submitScan(deps(store, chain, { offline: true, ref: stale as never }), card);
  assert.equal(out.color, "GREEN");
});

// ---------- 5. Máy bị thu hồi ----------

const problem = (status: number, code: string) => new ApiError({ type: "about:blank", title: code, status, detail: code, code });

test("máy bị thu hồi gửi hết lượt của mọi người; token hết hạn thì xin lại; dọn ca đã gửi", async () => {
  const file = newFile();
  const a = await rig({ file, user: "A" });
  await startShift(a.store, a.chain, "A", "sa");
  for (let i = 0; i < 12; i += 1) await a.chain.append({ event_id: id(), kind: "SCAN", method: "CASH", trip_id: "sa-t1", pos_result: "GREEN", shift_id: "sa" });
  const b = await rig({ file, user: "B" });
  await b.chain.append({ event_id: id(), kind: "TRIP_START", trip_id: "tb", direction: "OUT", shift_id: "sb" });
  b.chain.unbind();

  let tokens = 0;
  let calls = 0;
  const sent: SignedEvent[] = [];
  const res = await drainQueue({
    chain: b.chain,
    requestToken: async () => ({ sync_token: `t${++tokens}` }),
    send: async (events, token) => {
      if (++calls === 2 && token === "t1") throw problem(401, "INVALID_TOKEN");
      sent.push(...events);
      return reply()(events);
    },
  });
  assert.equal(res, "done");
  assert.equal(tokens, 2);
  assert.equal(sent.length, 14);
  assert.equal(b.chain.pendingAll(), 0);
  await b.store.purgeSentShifts();
  assert.equal(await b.store.getShift(), null);
  assert.equal((await b.store.anySubjectKey("sa-t1")) ?? null, null);
  assert.equal((await b.store.buildShiftLog("sa")).trips, 0);
});

test("máy không bị thu hồi thì thôi, giãn cách tăng dần", async () => {
  const { chain } = await rig();
  await chain.append({ event_id: id(), kind: "TRIP_START", trip_id: "t", direction: "OUT", shift_id: "s1" });
  chain.unbind();
  const res = await drainQueue({
    chain,
    requestToken: async () => {
      throw problem(403, "DEVICE_PROOF_INVALID");
    },
    send: async () => assert.fail("không được gửi"),
  });
  assert.equal(res, "not-revoked");
  assert.ok(retryDelayMs(0) >= 10_000);
  assert.ok(retryDelayMs(1) > retryDelayMs(0));
  assert.ok(retryDelayMs(30) <= 30 * 60_000);
});

test("lượt CCCD không lưu và không gửi ngày, tháng sinh", async () => {
  const a = await rig();
  await startShift(a.store, a.chain);
  await submitScan(deps(a.store, a.chain, { offline: true }), {
    method: "CCCD",
    cccd_hash: "ab".repeat(32),
    birth_year: 1950,
    birth_month: 2,
    birth_day: 5,
  });
  const row = (await a.store.getQueuedEvents(10)).at(-1)!;
  assert.match(row.payload, /"birth_year":1950/);
  assert.doesNotMatch(row.payload, /birth_month|birth_day/);
});
