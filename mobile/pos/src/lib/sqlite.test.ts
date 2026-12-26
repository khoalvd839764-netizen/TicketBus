import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { SqliteDb, SqliteParam } from "./db";
import { migrateDb, openSchemaVersion } from "./db";
import { PosSqliteStore, MAX_OFFLINE_QUEUE } from "./sqliteStore";
import { CircuitBreaker, CIRCUIT_DEFAULTS } from "./circuitBreaker";
import { detectReverseDirection, findNearestStop, haversineMeters } from "./gps";
import { hmacSha256Base64 } from "./hmac";
import type { KV } from "./kv";
import type { ShiftAssignment } from "@ticketbus/api-client";
import { cashPrice } from "./reference";
import { changeFor, sellRemaining, type SalePlan } from "./sale";
import { testDb } from "./testDb";

function makeNodeDb(): SqliteDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(":memory:");
  let inTx = false;
  const db: SqliteDb & { raw: DatabaseSync } = {
    raw,
    async exec(sql: string) {
      raw.exec(sql);
    },
    async run(sql: string, params: SqliteParam[] = []) {
      const stmt = raw.prepare(sql);
      const res = stmt.run(...params);
      return { changes: Number(res.changes ?? 0) };
    },
    async get<T>(sql: string, params: SqliteParam[] = []): Promise<T | null> {
      const stmt = raw.prepare(sql);
      const row = stmt.get(...params);
      return (row as T | undefined) ?? null;
    },
    async all<T>(sql: string, params: SqliteParam[] = []): Promise<T[]> {
      const stmt = raw.prepare(sql);
      return stmt.all(...params) as T[];
    },
    async transaction<T>(fn: (tx: SqliteDb) => Promise<T>): Promise<T> {
      if (inTx) return fn(db);
      inTx = true;
      raw.exec("BEGIN IMMEDIATE");
      try {
        const out = await fn(db);
        raw.exec("COMMIT");
        return out;
      } catch (err) {
        raw.exec("ROLLBACK");
        throw err;
      } finally {
        inTx = false;
      }
    },
  };
  return db;
}

function makeMemKv(): KV {
  const map = new Map<string, string>();
  return {
    async get(k) {
      return map.get(k) ?? null;
    },
    async set(k, v) {
      map.set(k, v);
    },
    async del(k) {
      map.delete(k);
    },
  };
}

test("SQLite schema và PRAGMA user_version khởi tạo đúng sqlite-pos.md", async () => {
  const db = makeNodeDb();
  await migrateDb(db);
  const ver = await openSchemaVersion(db);
  assert.equal(ver, 2);

  const tables = await db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name",
  );
  const names = new Set(tables.map((t) => t.name));
  for (const required of [
    "ref_versions",
    "blacklist",
    "revoked_certs",
    "server_keys",
    "policy",
    "routes",
    "route_stops",
    "planned_trips",
    "vehicle_schedule",
    "device_state",
    "current_shift",
    "trips",
    "events",
  ]) {
    assert.ok(names.has(required), `Thiếu bảng ${required}`);
  }
  const state = await db.get<{ id: number; last_seq: number }>("SELECT * FROM device_state WHERE id = 1");
  assert.equal(state?.last_seq, 0);

  // Chạy migrate lại lần 2 idempotent
  await migrateDb(db);
  assert.equal(await openSchemaVersion(db), 2);
});

test("Ghi sự kiện và trạng thái chuỗi trong một giao dịch; lỗi giữa chừng rollback sạch", async () => {
  const db = makeNodeDb();
  await migrateDb(db);
  const store = new PosSqliteStore(db);
  const key = Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");

  const e1 = await store.appendEventTx({
    eventId: "01900000-0000-7000-8000-000000000001",
    kind: "TRIP_START",
    tripId: "trip-1",
    tap: null,
    method: null,
    subjectKey: null,
    occurredAt: 1_700_000_000_000,
    buildPayload: (seq) => JSON.stringify({ event_id: "01900000-0000-7000-8000-000000000001", seq, kind: "TRIP_START" }),
    hmacKey: key,
    posResult: null,
    cashAmount: 0,
    receiptNo: null,
    sendState: "QUEUED",
  });
  assert.equal(e1.seq, 1);
  assert.equal(e1.prev_hmac, null);

  // Cố tình gây lỗi trùng receipt_no để kiểm rollback cả device_state
  await store.appendEventTx({
    eventId: "01900000-0000-7000-8000-000000000002",
    kind: "SCAN",
    tripId: "trip-1",
    tap: "ON",
    method: "CASH",
    subjectKey: null,
    occurredAt: 1_700_000_001_000,
    buildPayload: (seq) => JSON.stringify({ event_id: "01900000-0000-7000-8000-000000000002", seq, kind: "SCAN" }),
    hmacKey: key,
    posResult: "GREEN",
    cashAmount: 6000,
    receiptNo: "R-1",
    sendState: "SENDING",
  });

  await assert.rejects(() =>
    store.appendEventTx({
      eventId: "01900000-0000-7000-8000-000000000003",
      kind: "SCAN",
      tripId: "trip-1",
      tap: "ON",
      method: "CASH",
      subjectKey: null,
      occurredAt: 1_700_000_002_000,
      buildPayload: (seq) => JSON.stringify({ event_id: "01900000-0000-7000-8000-000000000003", seq, kind: "SCAN" }),
      hmacKey: key,
      posResult: "GREEN",
      cashAmount: 6000,
      receiptNo: "R-1", // trùng!
      sendState: "QUEUED",
    }),
  );

  // last_seq vẫn là 2 (không nhảy lên 3)
  const st = await store.getDeviceState();
  assert.equal(st.lastSeq, 2);

  // Mở lại app: mọi dòng SENDING chuyển sang QUEUED
  const recovered = await store.recoverSendingEvents();
  assert.equal(recovered, 1);
  const queued = await store.getQueuedEvents(10);
  assert.equal(queued.length, 2);
  assert.equal(queued[1].send_state, "QUEUED");
});

test("Chuyển hàng đợi, chuỗi HMAC, sổ ca từ expo-secure-store sang SQLite không mất lượt, không nhảy seq", async () => {
  const kv = makeMemKv();
  const key = Buffer.from("abcdef0123456789abcdef0123456789").toString("base64");
  const p1 = JSON.stringify({ event_id: "ev-1", seq: 1, kind: "TRIP_START", trip_id: "t1", occurred_at: 1000 });
  const h1 = hmacSha256Base64(key, null, p1);
  const p2 = JSON.stringify({ event_id: "ev-2", seq: 2, kind: "SCAN", trip_id: "t1", method: "NFC", tap: "ON", occurred_at: 2000 });
  const h2 = hmacSha256Base64(key, h1, p2);

  await kv.set("tb_pos_chain", JSON.stringify({ keyTag: "tag", seq: 2, lastHmac: h2, head: 1 }));
  await kv.set("tb_pos_q_1", JSON.stringify({ seq: 1, eventId: "ev-1", userId: "u1", at: 1000, signed: { payload: p1, prev_hmac: null, hmac: h1 } }));
  await kv.set("tb_pos_q_2", JSON.stringify({ seq: 2, eventId: "ev-2", userId: "u1", at: 2000, signed: { payload: p2, prev_hmac: h1, hmac: h2 } }));
  await kv.set(
    "tb_pos_shift",
    JSON.stringify({
      userId: "u1",
      shift: {
        id: "sh-1",
        opened_at: "2026-12-23T01:00:00Z",
        clock_offset_ms: 500,
        status: "OPEN",
        assignment: {
          id: "as-1",
          route: { id: "r1", ref: "01", name: "Bến Thành" },
          fare_mode: "FLAT",
          vehicle_plate: "51B-123.45",
          has_exit_reader: false,
          duty: "ATTENDANT",
          start_at: "2026-12-23T01:00:00Z",
          end_at: "2026-12-23T09:00:00Z",
          planned_trip_count: null,
        },
      },
    }),
  );

  const db = makeNodeDb();
  await migrateDb(db);
  const store = new PosSqliteStore(db);
  const migrated = await store.migrateFromSecureStore(kv);
  assert.equal(migrated.events, 2);
  assert.equal(migrated.lastSeq, 2);

  // Chạy lại không trùng
  const again = await store.migrateFromSecureStore(kv);
  assert.equal(again.events, 0);

  const st = await store.getDeviceState();
  assert.equal(st.lastSeq, 2);
  assert.equal(st.lastHmac, h2);
  assert.equal(st.clockOffsetMs, 500);
  assert.equal(await store.countQueuedEvents(), 2);
  assert.equal(await kv.get("tb_pos_q_1"), null);
});

test("CircuitBreaker: 3 lỗi liên tiếp mở cầu dao, OS offline mở ngay, 2 health check < 300ms mới đóng", () => {
  assert.equal(CIRCUIT_DEFAULTS.showLocalAfterMs, 700);
  assert.equal(CIRCUIT_DEFAULTS.bgTimeoutMs, 2000);
  assert.equal(CIRCUIT_DEFAULTS.failureThreshold, 3);
  assert.equal(CIRCUIT_DEFAULTS.healthIntervalMs, 10_000);
  assert.equal(CIRCUIT_DEFAULTS.healthMaxMs, 300);
  assert.equal(CIRCUIT_DEFAULTS.healthOkThreshold, 2);

  const cb = new CircuitBreaker();
  assert.equal(cb.isOffline, false);

  cb.onFailure();
  cb.onFailure();
  assert.equal(cb.isOffline, false);
  cb.onSuccess();
  cb.onFailure();
  cb.onFailure();
  assert.equal(cb.isOffline, false);
  cb.onFailure();
  assert.equal(cb.isOffline, true);

  // Health check chậm >= 300ms không đóng được
  cb.recordHealthCheck(true, 350);
  assert.equal(cb.isOffline, true);
  // 1 lần nhanh chưa đủ
  cb.recordHealthCheck(true, 120);
  assert.equal(cb.isOffline, true);
  // 1 lần lỗi reset đếm
  cb.recordHealthCheck(false, 50);
  cb.recordHealthCheck(true, 80);
  assert.equal(cb.isOffline, true);
  // 2 lần liên tiếp < 300ms mới đóng
  cb.recordHealthCheck(true, 150);
  assert.equal(cb.isOffline, false);

  // OS báo mất mạng mở ngay không cần đếm 3
  cb.onOsOffline();
  assert.equal(cb.isOffline, true);
});

test("GPS: chọn trạm gần nhất theo chiều chạy và cảnh báo chạy ngược chiều (B8)", () => {
  const stops = [
    { seq: 1, name: "Trạm 1", lat: 10.7700, lng: 106.6900 },
    { seq: 2, name: "Trạm 2", lat: 10.7750, lng: 106.6900 },
    { seq: 3, name: "Trạm 3", lat: 10.7800, lng: 106.6900 },
  ];
  assert.ok(haversineMeters(stops[0], stops[1]) > 500);
  const idx = findNearestStop(stops, 10.7748, 106.6901, 0);
  assert.equal(idx, 1);

  // Không lùi khi xe chỉ hơi dao động gần trạm 2
  const idx2 = findNearestStop(stops, 10.7746, 106.6900, 1);
  assert.equal(idx2, 1);

  // Đã tới trạm cuối (idx=2) mà rời xa rồi quay về phía trạm trước -> cảnh báo ngược chiều
  const reverse = detectReverseDirection(stops, 10.7740, 106.6900, 2, 150);
  assert.equal(reverse, true);
  const normalAtLast = detectReverseDirection(stops, 10.7801, 106.6900, 2, 150);
  assert.equal(normalAtLast, false);
});

test("Hàng đợi đầy 50.000 lượt: vẫn truy vấn/chặn trùng nhanh, không nhận lượt offline mới", async () => {
  const db = makeNodeDb();
  await migrateDb(db);
  const store = new PosSqliteStore(db);

  // Nạp nhanh 50.000 dòng bằng transaction lớn
  const t0 = Date.now();
  await db.transaction(async () => {
    const stmt = db.raw.prepare(
      `INSERT INTO events (seq, event_id, kind, trip_id, tap, method, subject_key, occurred_at, payload, prev_hmac, hmac, pos_result, cash_amount, send_state)
       VALUES (?, ?, 'SCAN', 'trip-50k', 'ON', 'NFC', ?, ?, '{}', NULL, X'01', 'GREEN', 0, 'QUEUED')`,
    );
    for (let i = 1; i <= MAX_OFFLINE_QUEUE; i += 1) {
      stmt.run(i, `ev-${i}`, `subj-${i % 1000}`, 1_700_000_000_000 + i);
    }
    await db.run("UPDATE device_state SET last_seq = ? WHERE id = 1", [MAX_OFFLINE_QUEUE]);
  });
  const loadMs = Date.now() - t0;

  const t1 = Date.now();
  const count = await store.countQueuedEvents();
  const dup = await store.hasDuplicateInTrip("trip-50k", "subj-42", "ON");
  const batch = await store.getQueuedEvents(10);
  const queryMs = Date.now() - t1;

  assert.equal(count, MAX_OFFLINE_QUEUE);
  assert.equal(dup, true);
  assert.equal(batch.length, 10);
  assert.ok(queryMs < 1000, `Truy vấn quá chậm: ${queryMs} ms`);
  console.log(`[bench 50k] load=${loadMs}ms query+dup+batch=${queryMs}ms`);
});

test("GPS ở quá xa tuyến thì giữ nguyên trạm, không báo ngược chiều", () => {
  const stops = [
    { seq: 1, name: "A", lat: 10.77, lng: 106.69 },
    { seq: 2, name: "B", lat: 10.775, lng: 106.69 },
    { seq: 3, name: "C", lat: 10.78, lng: 106.69 },
  ];
  assert.equal(findNearestStop(stops, 37.42, -122.08, 0), 0);
  assert.equal(detectReverseDirection(stops, 9.5, 106.69, 2), false);
});

test("giá vé lẻ theo chiều: tuyến hai chiều khác giá, thiếu trường thì dùng ticket_price", async () => {
  const store = new PosSqliteStore(await testDb());
  const route = {
    id: "r2d",
    ref: "150",
    name: "Hai chiều khác giá",
    fare_mode: "STOP_COUNT" as const,
    exit_methods: ["APP" as const],
    ticket_price: 15000,
    ticket_price_by_direction: { OUT: 15000, BACK: 10000 },
    stops: [],
  };
  const assignment = { id: "a1", route: { id: "r2d", ref: "150", name: route.name } } as ShiftAssignment;
  await store.applyReferenceItem({ kind: "ROUTE", version: 1, data: route });
  const both = (await store.loadRefBundle(assignment))!;
  assert.deepEqual([cashPrice(both, "OUT"), cashPrice(both, "BACK")], [15000, 10000]);

  // Đợt bán theo chiều về: thu, thối và tiền mỗi vé theo giá chiều về
  const price = cashPrice(both, "BACK");
  assert.deepEqual(changeFor(2 * price, 50000), { ok: true, change: 30000, missing: 0 });
  const amounts: number[] = [];
  let n = 0;
  const plan: SalePlan = { tripId: "t", qty: 2, price, given: 50000, items: [] };
  await sellRemaining(plan, {
    newItem: async () => ({ eventId: `e${(n += 1)}`, receipt: `150-${n}` }),
    record: async () => {
      amounts.push(plan.price);
      return "recorded";
    },
    save: async () => {},
  });
  assert.deepEqual(amounts, [10000, 10000]);

  const old = { ...route, ticket_price_by_direction: undefined };
  await store.applyReferenceItem({ kind: "ROUTE", version: 2, data: old });
  const single = (await store.loadRefBundle(assignment))!;
  assert.deepEqual([cashPrice(single, "OUT"), cashPrice(single, "BACK")], [15000, 15000]);
});
