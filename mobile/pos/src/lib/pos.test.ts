import test from "node:test";
import { mapCorners } from "./track";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { SignedEvent, SyncResponse } from "@ticketbus/api-client";
import { EventChain } from "./chain";
import { classifyCode, createScanGate } from "./codes";
import { ageFromBirthYear, formatTime, groupPairingCode } from "./format";
import { cccdHash } from "./hmac";
import { getLong, serial, setLong, CHUNK, type KV } from "./kv";
import { loadReference } from "./reference";
import { PosSqliteStore } from "./sqliteStore";
import { testDb } from "./testDb";
import { cashSuggestions, changeFor, receiptNo, sellRemaining, soldCount, type SalePlan } from "./sale";
import { confirmEvent, countEvent, newLog, startTrip, summaryRows, tripBreakdown } from "./shiftLog";
import { moveStop, stopView } from "./stops";
import { createRandom, uuid7 } from "./uuid7";

const KEY = Buffer.from("khoa-may-de-thu").toString("base64");

function memory(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get: async (k) => data.get(k) ?? null,
    set: async (k, v) => {
      await new Promise((r) => setTimeout(r, Math.random() * 3));
      data.set(k, v);
    },
    del: async (k) => void data.delete(k),
  };
}

const newStore = async () => new PosSqliteStore(await testDb());

const ok = (events: SignedEvent[]): SyncResponse => ({
  acks: events.map((e) => ({ event_id: JSON.parse(e.payload).event_id, status: "ACCEPTED", scan: null, reject_code: null })),
});

test("phân loại mã CCCD và vé", () => {
  assert.deepEqual(classifyCode("079059000123|123456789|Nguyễn Văn A|05021959|Nam|HCM|01012022"), {
    type: "CCCD",
    number: "079059000123",
    birthYear: 1959,
    birthMonth: 2,
    birthDay: 5,
  });
  // BUG-050: tính tuổi chính xác theo ngày/tháng/năm sinh (giờ VN UTC+7)
  const dec26_2026 = Date.parse("2026-12-26T05:00:00Z"); // 26/12/2026 12:00 VN
  assert.equal(ageFromBirthYear(1966, dec26_2026, 12, 26), 60);
  assert.equal(ageFromBirthYear(1966, dec26_2026, 12, 27), 59);
  assert.equal(ageFromBirthYear(1966, dec26_2026, 1, 1), 60);
  assert.equal(classifyCode("07905900012|x|y|05021959").type, "TICKET");
  assert.equal(classifyCode("079059000123|x|y|99991959").type, "TICKET");
  assert.equal(classifyCode("DEVQR:abc:123").type, "TICKET");
  assert.equal(classifyCode("TBC1:6BF A").type, "CHILD");
  assert.equal(classifyCode("TBCHILD:1").type, "TICKET");
});

test("một mã trước camera chỉ nhận một lần", () => {
  const gate = createScanGate(3000);
  assert.equal(gate("a", 0), true);
  assert.equal(gate("a", 100), false);
  assert.equal(gate("a", 3000), false);
  assert.equal(gate("b", 3001), true);
  assert.equal(gate("a", 7000), true);
  // Đang hiện kết quả thì mã mới chưa bị "tiêu", hết bận vẫn đọc được
  assert.equal(gate("c", 7100, true), false);
  assert.equal(gate("c", 7200), true);
});

test("băm CCCD là HMAC-SHA256 của 12 số, lặp lại được", () => {
  const expected = createHmac("sha256", Buffer.from(KEY, "base64")).update("079059000123").digest("hex");
  assert.equal(cccdHash(KEY, "079059000123"), expected);
});

test("uuid7 đúng phiên bản, tăng theo giờ, không trùng", () => {
  const random = createRandom("hạt giống");
  const ids = new Set(Array.from({ length: 500 }, () => uuid7(random, 1_700_000_000_000)));
  assert.equal(ids.size, 500);
  assert.match([...ids][0], /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.ok(uuid7(random, 1_700_000_000_000) < uuid7(random, 1_700_000_000_001));
});

test("chuỗi dài được chia khúc", async () => {
  const kv = memory();
  const long = "x".repeat(CHUNK * 3 + 7);
  await setLong(kv, "k", long);
  assert.equal(kv.data.get("k"), "#4");
  assert.equal(await getLong(kv, "k"), long);
});

test("serial chạy lần lượt kể cả khi việc trước lỗi", async () => {
  const run = serial();
  const out: number[] = [];
  const a = run(async () => {
    await new Promise((r) => setTimeout(r, 10));
    out.push(1);
    throw new Error("x");
  });
  const b = run(async () => void out.push(2));
  await assert.rejects(a);
  await b;
  assert.deepEqual(out, [1, 2]);
});

test("gọi gần nhau vẫn đúng seq và chuỗi HMAC", async () => {
  const sent: SignedEvent[] = [];
  const chain = new EventChain({ store: await newStore(), send: async (e) => (sent.push(...e), ok(e)) });
  await chain.bind("u1", KEY);
  await Promise.all([1, 2, 3, 4].map(async (i) => {
    await chain.append({ event_id: `e${i}` });
    await chain.flush();
  }));
  assert.deepEqual(sent.map((s) => JSON.parse(s.payload).seq), [1, 2, 3, 4]);
  sent.forEach((s, i) => {
    assert.equal(s.prev_hmac, i ? sent[i - 1].hmac : null);
    const mac = createHmac("sha256", Buffer.from(KEY, "base64")).update((s.prev_hmac ?? "") + s.payload).digest("base64");
    assert.equal(s.hmac, mac);
  });
});

test("lỗi bất kỳ giữ sự kiện, gửi lại nguyên payload và đúng thứ tự, còn sau khi mở lại app", async () => {
  const store = await newStore();
  let down = true;
  const sent: SignedEvent[] = [];
  const send = async (e: SignedEvent[]) => {
    sent.push(...e);
    if (down) throw new Error("HTTP 500");
    return ok(e);
  };
  const first = new EventChain({ store, send });
  await first.bind("u1", KEY);
  await first.append({ event_id: "a" });
  assert.equal((await first.flush()).ok, false);
  await first.append({ event_id: "b" });
  await first.append({ event_id: "a" });
  assert.equal(first.pending().length, 2);
  const original = sent[0].payload;

  const second = new EventChain({ store, send });
  await second.load();
  await second.bind("u1", KEY);
  assert.equal(second.lastSeq, 2);
  down = false;
  sent.length = 0;
  assert.equal((await second.flush()).ok, true);
  assert.equal(sent[0].payload, original);
  assert.deepEqual(sent.map((s) => JSON.parse(s.payload).event_id), ["a", "b"]);
  await second.append({ event_id: "c" });
  assert.equal(second.lastSeq, 3);
});

test("thiếu ack thì gửi lại; người khác đăng nhập không gửi lượt của mình", async () => {
  const chain = new EventChain({ store: await newStore(), send: async () => ({ acks: [] }) });
  await chain.bind("u1", KEY);
  await chain.append({ event_id: "a" });
  assert.equal((await chain.flush()).ok, false);
  assert.equal(chain.pending().length, 1);
  await chain.bind("u2", KEY);
  assert.equal(chain.pending().length, 0);
  assert.equal(chain.pendingAll(), 1);
});

test("máy mất dữ liệu cục bộ thì đếm tiếp theo server; còn hàng đợi thì giữ chuỗi của máy", async () => {
  const chain = new EventChain({ store: await newStore(), send: async (e) => ok(e) });
  await chain.bind("u1", KEY, { last_seq: 7, last_hmac: "abc=" });
  const e = await chain.append({ event_id: "a" });
  assert.equal(e.seq, 8);
  assert.equal(e.signed.prev_hmac, "abc=");
  await chain.bind("u1", KEY, { last_seq: 99, last_hmac: "x=" });
  assert.equal(chain.lastSeq, 8);
});

test("tiền gợi ý, tiền thối, số biên lai", () => {
  assert.deepEqual(cashSuggestions(15000), [20000, 50000, 100000, 200000]);
  assert.deepEqual(cashSuggestions(30000), [50000, 100000, 200000, 500000]);
  assert.equal(cashSuggestions(700000).length, 4);
  assert.deepEqual(changeFor(30000, 50000), { ok: true, change: 20000, missing: 0 });
  assert.deepEqual(changeFor(30000, 20000), { ok: false, change: 0, missing: 10000 });
  assert.equal(receiptNo("150", 231), "150-0231");
});

test("lỗi giữa chừng chỉ ghi phần còn thiếu, không thu hai lần", async () => {
  const plan: SalePlan = { tripId: "t", qty: 3, price: 7000, given: null, items: [] };
  const recorded: string[] = [];
  let n = 0;
  let fail = true;
  const deps = {
    newItem: async () => ({ eventId: `e${++n}`, receipt: `08-000${n}` }),
    record: async (item: { eventId: string }) => {
      if (fail && recorded.length === 1) throw new Error("đầy bộ nhớ");
      recorded.push(item.eventId);
      return "recorded" as const;
    },
    save: async () => {},
  };
  await assert.rejects(sellRemaining(plan, deps));
  assert.equal(soldCount(plan), 1);
  fail = false;
  await sellRemaining(plan, deps);
  assert.deepEqual(recorded, ["e1", "e2", "e3"]);
  assert.equal(soldCount(plan), 3);
});

test("server từ chối thì không tính là đã bán", async () => {
  const plan: SalePlan = { tripId: "t", qty: 2, price: 7000, given: null, items: [] };
  let n = 0;
  const res = await sellRemaining(plan, {
    newItem: async () => ({ eventId: `e${++n}`, receipt: `r${n}` }),
    record: async (i) => (i.eventId === "e2" ? "rejected" : "recorded"),
    save: async () => {},
  });
  assert.equal(res.rejected, true);
  assert.equal(soldCount(res.plan), 1);
});

test("trạm", () => {
  const stops = [1, 2, 3].map((seq) => ({ seq, name: `T${seq}` }));
  assert.deepEqual(stopView(stops, 0), { current: stops[0], next: stops[1], remaining: 2, atLast: false });
  assert.equal(stopView(stops, 2).atLast, true);
  assert.equal(moveStop(3, 2, 1), 2);
  assert.equal(moveStop(3, 0, -1), 0);
});

test("sổ ca: tính một lần, server từ chối muộn thì trừ lại", () => {
  let log = startTrip(newLog("s", true), { id: "t", direction: "OUT", startedAt: "" });
  log = countEvent(log, "a", { method: "CASH", cash: 7000, tripId: "t" }, false);
  log = countEvent(log, "a", { method: "CASH", cash: 7000, tripId: "t" }, false);
  log = countEvent(log, "b", { method: "QR", cash: 0, tripId: "t" }, true);
  assert.equal(log.trip?.count, 2);
  assert.equal(log.cash, 7000);
  log = confirmEvent(log, "a", false);
  assert.equal(log.cash, 0);
  assert.equal(log.trip?.count, 1);
  assert.deepEqual(summaryRows(log.counts, log.trips)[1], ["QR", 1]);
});

test("server chưa có API tham chiếu thì lấy giá và trạm từ tuyến công khai", async () => {
  const route = {
    listed_fare: 7000,
    exit_methods: [],
    directions: [{ direction: "OUT", stops: [{ seq: 2, name: "B" }, { seq: 1, name: "A" }] }],
  };
  const notFound = Object.assign(new Error("404"), { problem: { status: 404, code: "HTTP_ERROR" } });
  const ref = await loadReference(
    { getPosReference: async () => Promise.reject(notFound), getPublicRoute: async () => route as never },
    { id: "a1", route: { id: "r1" } },
  );
  assert.equal(ref.ticketPrice, 7000);
  assert.deepEqual(ref.stops.OUT.map((s) => s.name), ["A", "B"]);
  assert.equal(ref.policy, null);
  const down = Object.assign(new Error("net"), { problem: { status: 0, code: "NETWORK_ERROR" } });
  await assert.rejects(
    loadReference({ getPosReference: async () => Promise.reject(down), getPublicRoute: async () => route as never }, { id: "a1", route: { id: "r1" } }),
  );
});

test("giờ Việt Nam và mã ghép máy", () => {
  assert.equal(formatTime("2026-12-22T03:42:00Z"), "10:42");
  assert.equal(groupPairingCode("K7M2QX"), "K7M 2QX");
});

test("khung bám mã: đổi tọa độ ảnh camera sang khung xem, cắt đều hai bên", () => {
  const view = { width: 332, height: 386 };
  const [mid] = mapCorners([{ x: 360, y: 640 }], { width: 1280, height: 720 }, view, true);
  assert.deepEqual([Math.round(mid.x), Math.round(mid.y)], [166, 193]);
  const [corner] = mapCorners([{ x: 0, y: 0 }], { width: 1280, height: 720 }, view, true);
  assert.equal(Math.round(corner.x), 0);
  assert.ok(corner.y < 0);
  assert.deepEqual(mapCorners([{ x: 1, y: 1 }], { width: 0, height: 0 }, view, true), []);
});

test("phân loại lượt của chuyến khớp tổng, bỏ khi sổ thiếu", () => {
  let log = startTrip(newLog("s", true), { id: "t", direction: "OUT", startedAt: "" });
  log = countEvent(log, "a", { method: "QR", cash: 0, tripId: "t" }, true);
  log = countEvent(log, "b", { method: "CCCD", cash: 0, tripId: "t" }, true);
  log = countEvent(log, "c", { method: "CASH", cash: 7000, tripId: "t" }, false);
  log = countEvent(log, "d", { method: "CHILD_QR", cash: 0, tripId: "t" }, true);
  assert.deepEqual(tripBreakdown(log), { qrNfc: 1, free: 1, child: 1, cash: 1 });
  assert.deepEqual(tripBreakdown(confirmEvent(log, "c", false)), { qrNfc: 1, free: 1, child: 1, cash: 0 });
  assert.equal(tripBreakdown({ ...log, complete: false }), null);
  assert.equal(tripBreakdown({ ...log, trip: { ...log.trip!, counts: undefined } }), null);
});
