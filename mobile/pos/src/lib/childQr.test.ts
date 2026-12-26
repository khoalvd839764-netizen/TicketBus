import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { base45Encode, cborEncode, derSignatureToRs64 } from "@ticketbus/api-client";
import { EventChain } from "./chain";
import { CHILD_QR_PREFIX, verifyChildQrAtPos, vnDate } from "./childQr";
import { sha256 } from "./hmac";
import { submitScan, type ScanDeps } from "./scanFlow";
import { PosSqliteStore } from "./sqliteStore";
import { testDb } from "./testDb";

const CHILD_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const NOW = Date.parse("2026-12-23T03:00:00Z");

const server = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const spki = server.publicKey.export({ type: "spki", format: "der" });
const keyId = sha256(new Uint8Array(spki)).slice(0, 8);
const serverKeys = [{ key_id: Buffer.from(keyId).toString("hex"), public_key: spki.toString("base64"), valid_to: null }];

function childQr(version = 1, validUntil = "2030-01-01", signer = server.privateKey): string {
  const body = [1, new Uint8Array(Buffer.from(CHILD_ID.replace(/-/g, ""), "hex")), version, validUntil, keyId];
  const der = crypto.sign("sha256", cborEncode(body), signer);
  return CHILD_QR_PREFIX + base45Encode(cborEncode([...body, derSignatureToRs64(new Uint8Array(der))]));
}

const check = (qr: string, blocked?: number | null) =>
  verifyChildQrAtPos(qr, { serverKeys, blockedVersion: async () => blocked, nowMs: NOW });

const codeOf = async (p: ReturnType<typeof check>) => {
  const r = await p;
  return r.ok ? "OK" : r.code;
};

test("mã trẻ em ký thật: hợp lệ, sai chữ ký, hết hạn, sai dạng", async () => {
  const ok = await check(childQr());
  assert.deepEqual(ok, { ok: true, childPassId: CHILD_ID, qrVersion: 1, validUntil: "2030-01-01" });
  const other = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  assert.equal(await codeOf(check(childQr(1, "2030-01-01", other.privateKey))), "CHILD_QR_INVALID");
  assert.equal(await codeOf(check(childQr(1, "2026-12-22"))), "CHILD_QR_EXPIRED");
  // Đúng ngày sinh nhật 16 tuổi (valid_until) đã hết hạn, hôm trước còn dùng được
  assert.equal(await codeOf(check(childQr(1, "2026-12-23"))), "CHILD_QR_EXPIRED");
  assert.equal(await codeOf(check(childQr(1, "2026-12-24"))), "OK");
  assert.equal(await codeOf(check("TBC1:demo")), "CHILD_QR_INVALID");
  // 18:00 UTC đã là ngày hôm sau theo giờ Việt Nam
  assert.equal(vnDate(Date.parse("2026-12-23T18:00:00Z")), "2026-12-24");
});

test("chặn theo phiên bản: danh sách >= mã thì chặn, mã đổi mới hơn thì qua", async () => {
  assert.equal(await codeOf(check(childQr(1), 1)), "CHILD_QR_LOCKED");
  assert.equal(await codeOf(check(childQr(2), 3)), "CHILD_QR_LOCKED");
  assert.equal(await codeOf(check(childQr(2), 1)), "OK");
  assert.equal(await codeOf(check(childQr(2), null)), "CHILD_QR_LOCKED");
});

test("quét mã trẻ em khi mất mạng: Xanh và vào hàng đợi, quẹt lại Vàng, bị chặn thì Đỏ", async () => {
  const store = new PosSqliteStore(await testDb());
  await store.applyReferenceItem({ kind: "SERVER_KEYS", version: 1, data: serverKeys });
  const chain = new EventChain({
    store,
    send: async () => {
      throw new Error("mất mạng");
    },
  });
  await chain.load();
  await chain.bind("u1", Buffer.from("khoa-may-de-thu").toString("base64"));
  let n = 0;
  const deps: ScanDeps = {
    store,
    chain,
    shift: { id: "shift-1", clock_offset_ms: NOW - Date.now() } as ScanDeps["shift"],
    trip: { id: "trip-1", direction: "OUT", stopIndex: 0, adjusted: false, subjects: {} } as unknown as ScanDeps["trip"],
    ref: null,
    offline: true,
    gps: null,
    newId: () => `ev-${(n += 1)}`,
    flush: () => chain.flush(),
    onNetFailure: () => {},
    showAfterMs: 10,
    bgTimeoutMs: 20,
  };
  const first = await submitScan(deps, { method: "CHILD_QR", qr: childQr() });
  assert.deepEqual([first.color, first.method, first.pending], ["GREEN", "CHILD_QR", "offline"]);
  assert.equal((await submitScan(deps, { method: "CHILD_QR", qr: childQr() })).color, "YELLOW");

  const kid = await submitScan(deps, { method: "COMPANION", companion_of_id: "parent-1" });
  assert.equal(kid.color, "GREEN");
  assert.equal(await store.countQueuedEvents(), 2);

  await store.applyReferenceItem({
    kind: "BLACKLIST",
    version: 1,
    data: { full: true, upserts: [{ target_type: "CHILD_PASS", match_key: CHILD_ID, reason: "LOCKED", child_qr_version: 1 }], removals: [] },
  });
  const blocked = await submitScan({ ...deps, trip: { ...deps.trip, id: "trip-2" } }, { method: "CHILD_QR", qr: childQr() });
  assert.deepEqual([blocked.color, blocked.code], ["RED", "CHILD_QR_LOCKED"]);
});

test("CHILD_QR_ENABLED tắt: quét mã trẻ em khi mất mạng ra Đỏ và không vào hàng đợi", async () => {
  const store = new PosSqliteStore(await testDb());
  await store.applyReferenceItem({ kind: "SERVER_KEYS", version: 1, data: serverKeys });
  const chain = new EventChain({
    store,
    send: async () => {
      throw new Error("mất mạng");
    },
  });
  await chain.load();
  await chain.bind("u1", Buffer.from("khoa-may-de-thu").toString("base64"));
  const deps: ScanDeps = {
    store,
    chain,
    shift: { id: "shift-1", clock_offset_ms: NOW - Date.now() } as ScanDeps["shift"],
    trip: { id: "trip-1", direction: "OUT", stopIndex: 0, adjusted: false, subjects: {} } as unknown as ScanDeps["trip"],
    ref: { policy: { CHILD_QR_ENABLED: "false" }, stops: {} } as unknown as ScanDeps["ref"],
    offline: true,
    gps: null,
    newId: () => "ev-off",
    flush: () => chain.flush(),
    onNetFailure: () => {},
    showAfterMs: 10,
    bgTimeoutMs: 20,
  };
  const off = await submitScan(deps, { method: "CHILD_QR", qr: childQr() });
  assert.deepEqual([off.color, off.code], ["RED", "CHILD_QR_DISABLED"]);
  assert.equal(await store.countQueuedEvents(), 0);
});
