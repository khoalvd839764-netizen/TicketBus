import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@ticketbus/api-client";
import {
  describeResult,
  MoneyOpRunner,
  PendingOpError,
  type MoneyOp,
  type MoneyResult,
  type PendingRecord,
  type PendingStore,
} from "./moneyOps";

const problem = (status: number, code: string) =>
  new ApiError({ type: "about:blank", title: code, status, detail: code, code });

function memoryStore() {
  const map = new Map<string, string>();
  const store: PendingStore = {
    load: async (u) => (map.has(u) ? (JSON.parse(map.get(u) as string) as PendingRecord) : null),
    save: async (r) => void map.set(r.userId, JSON.stringify(r)),
    remove: async (u) => void map.delete(u),
  };
  return { map, store };
}

const RETURN_OP = {
  kind: "RETURN" as const,
  cardId: "c1",
  body: { customer_consent: true, card_damaged: false, expected_total_paid_out: 29_000, expected_kept_in_wallet: 0 },
};
const PAID = { idempotent: true, card_id: "c1", total_paid_out: 29_000 } as MoneyResult;

/** Mỗi lần gửi lấy một kịch bản: trả kết quả hoặc ném lỗi. */
function runner(script: Array<MoneyResult | Error>, store: PendingStore) {
  const sent: Array<{ key: string; op: MoneyOp }> = [];
  let seq = 0;
  const r = new MoneyOpRunner(
    store,
    async (record) => {
      sent.push({ key: record.key, op: record.op });
      const next = script.shift() as MoneyResult | Error;
      if (next instanceof Error) throw next;
      return next;
    },
    () => `key-${++seq}`,
  );
  return { r, sent };
}

test("mat mang: giu khoa, gui lai cung khoa va cung noi dung, xong moi xoa", async () => {
  for (const lost of [problem(0, "TIMEOUT_ERROR"), problem(0, "NETWORK_ERROR"), problem(502, "BAD_GATEWAY")]) {
    const { map, store } = memoryStore();
    const { r, sent } = runner([lost, PAID], store);
    assert.equal((await r.run("u1", "Trả thẻ", RETURN_OP)).status, "unknown");
    assert.equal(map.size, 1);
    await assert.rejects(r.run("u1", "Nạp", { kind: "TOPUP", body: { user_id: "x", amount: 10_000 } }), PendingOpError);
    const again = await r.retry();
    assert.equal(again.status, "done");
    assert.deepEqual(sent[1], sent[0]);
    assert.equal(map.size, 0);
  }
});

test("luu xuong may truoc khi gui; tat app mo lai van hoi lai dung thao tac do", async () => {
  const { map, store } = memoryStore();
  let savedWhenSent = 0;
  const first = new MoneyOpRunner(
    store,
    async () => {
      savedWhenSent = map.size;
      return new Promise<MoneyResult>(() => undefined); // app bị tắt khi đang chờ
    },
    () => "key-truoc-khi-tat",
  );
  void first.run("u1", "Trả thẻ 4821", RETURN_OP);
  await new Promise((done) => setTimeout(done, 5));
  assert.equal(savedWhenSent, 1);

  const { r, sent } = runner([PAID], store);
  assert.equal((await r.restore("u2"))?.key, undefined);
  assert.equal((await r.restore("u1"))?.title, "Trả thẻ 4821");
  assert.equal((await r.retry()).status, "done");
  assert.deepEqual(sent[0], { key: "key-truoc-khi-tat", op: RETURN_OP });
});

test("chua khoi phuc xong ma bam thao tac moi thi van bi chan", async () => {
  const { store } = memoryStore();
  await store.save({ key: "k", userId: "u1", title: "t", op: RETURN_OP, createdAt: "" });
  const { r, sent } = runner([PAID], store);
  await assert.rejects(r.run("u1", "Trả thẻ", RETURN_OP), PendingOpError);
  assert.equal(sent.length, 0);
});

test("loi nghiep vu dut diem thi bo khoa; thao tac sau dung khoa moi", async () => {
  const { map, store } = memoryStore();
  const { r, sent } = runner([problem(409, "CARD_NOT_ACTIVE"), PAID], store);
  assert.equal((await r.run("u1", "t", RETURN_OP)).status, "failed");
  assert.equal(map.size, 0);
  await r.run("u1", "t", RETURN_OP);
  assert.notEqual(sent[1]?.key, sent[0]?.key);
});

test("dang chua ro ma gap loi phien/may thi khong duoc coi la chua ghi; ca da dong thi chac chan chua ghi", async () => {
  for (const guard of [problem(401, "UNAUTHENTICATED"), problem(403, "DEVICE_REVOKED"), problem(403, "DEVICE_SUSPENDED")]) {
    const { map, store } = memoryStore();
    const { r } = runner([problem(0, "TIMEOUT_ERROR"), guard], store);
    await r.run("u1", "t", RETURN_OP);
    assert.equal((await r.retry()).status, "unknown");
    assert.equal(map.size, 1);
  }
  const { map, store } = memoryStore();
  const { r } = runner([problem(0, "TIMEOUT_ERROR"), problem(409, "SHIFT_NOT_OPEN")], store);
  await r.run("u1", "t", RETURN_OP);
  assert.equal((await r.retry()).status, "failed"); // server tìm kết quả cũ trước khi đòi ca
  assert.equal(map.size, 0);
});

test("khong luu duoc xuong may thi khong gui", async () => {
  const { r, sent } = runner([PAID], {
    load: async () => null,
    save: async () => {
      throw new Error("đầy bộ nhớ");
    },
    remove: async () => undefined,
  });
  assert.equal((await r.run("u1", "t", RETURN_OP)).status, "failed");
  assert.equal(sent.length, 0);
});

test("ket qua gui lai noi ro so can chi", () => {
  const s = describeResult("RETURN", { idempotent: true, card_id: "c", total_paid_out: 200_000, kept_in_wallet: 165_000 });
  assert.match(s.title, /200\.000đ/);
  assert.ok(s.lines.some((l) => /165\.000đ/.test(l)));
});
