import assert from "node:assert/strict";
import test from "node:test";
import { buildExitEventPayload, evaluateOfflineExitTap, signExitEvent } from "./exitReader";
import {
  applyExitSyncResults,
  countPendingExitEvents,
  enqueueExitEvent,
  initExitReaderSchema,
  listPendingExitEvents,
  listRejectedExitEvents,
} from "./exitReaderStore";
import { fakeExpoDatabase } from "./testDb";

test("vector HMAC dau doc khop tuyet doi voi backend/app/modules/pos_ops/domain/hmac_chain.py", () => {
  const keyB64 = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

  const p1 = buildExitEventPayload({
    event_id: "0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B",
    device_seq: 1,
    method: "NFC",
    card_uid: "04A1B2C3",
    qr_token: null,
    stop_seq: 7,
    scanned_at: "2026-12-23T08:30:00Z",
    lat: 10.776912,
    lng: 106.700888,
  });
  assert.equal(p1, "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b|1|NFC|04A1B2C3||7|1798014600000|10776912|106700888");

  const s1 = signExitEvent(keyB64, 0, null, {
    event_id: "0190A1B2-C3D4-7E5F-8A9B-0C1D2E3F4A5B",
    method: "NFC",
    card_uid: "04A1B2C3",
    stop_seq: 7,
    scanned_at: "2026-12-23T08:30:00Z",
    lat: 10.776912,
    lng: 106.700888,
  });
  assert.equal(s1.device_seq, 1);
  assert.equal(s1.hmac_hex, "8d3191483e24145e1607014dab50f609311423dc78abec50ea17f63ca55f7509");

  const s2 = signExitEvent(keyB64, s1.device_seq, s1.hmac_hex, {
    event_id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c",
    method: "QR",
    card_uid: null,
    qr_token: "TBQ1:SAMPLE",
    stop_seq: 12,
    scanned_at: "2026-12-23T08:45:00Z",
    lat: null,
    lng: null,
  });
  assert.equal(s2.device_seq, 2);
  assert.equal(s2.hmac_hex, "31817098ab05433907023c1e77de0896a7e2a61e4a5a648d47090276548ea3ac");
});

test("dau doc offline khong bao gio tra Do va chong quet trung 10 phut", () => {
  const recent = new Map<string, number>();
  const first = evaluateOfflineExitTap(
    { event_id: "evt-1", method: "NFC", card_uid: "CARD-1", stop_seq: 8, scanned_at: "2026-12-23T08:00:00Z" },
    recent,
    1000,
  );
  assert.equal(first.response.result, "GREEN");
  assert.equal(first.queued, true);

  const dup = evaluateOfflineExitTap(
    { event_id: "evt-2", method: "NFC", card_uid: "CARD-1", stop_seq: 8, scanned_at: "2026-12-23T08:01:00Z" },
    recent,
    60_000,
  );
  assert.equal(dup.response.result, "YELLOW");
  assert.equal(dup.queued, false);
});

test("SQLite queue: ACCEPTED/DUPLICATE xoa, REJECTED giu lai cho IT va khong chan su kien sau", async () => {
  const db = fakeExpoDatabase(":memory:");
  await initExitReaderSchema(db);
  const keyB64 = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

  const s1 = signExitEvent(keyB64, 0, null, {
    event_id: "0190a1b2-0000-7000-8000-000000000001",
    method: "NFC",
    card_uid: "CARD-1",
    stop_seq: 5,
    scanned_at: "2026-12-23T08:00:00Z",
  });
  const s2 = signExitEvent(keyB64, s1.device_seq, s1.hmac_hex, {
    event_id: "0190a1b2-0000-7000-8000-000000000002",
    method: "NFC",
    card_uid: "CARD-2",
    stop_seq: 6,
    scanned_at: "2026-12-23T08:01:00Z",
  });
  const s3 = signExitEvent(keyB64, s2.device_seq, s2.hmac_hex, {
    event_id: "0190a1b2-0000-7000-8000-000000000003",
    method: "NFC",
    card_uid: "CARD-3",
    stop_seq: 7,
    scanned_at: "2026-12-23T08:02:00Z",
  });

  await enqueueExitEvent(db, s1);
  await enqueueExitEvent(db, s2);
  await enqueueExitEvent(db, s3);
  assert.equal(await countPendingExitEvents(db), 3);

  const summary = await applyExitSyncResults(db, [
    { event_id: s1.event_id, status: "ACCEPTED", reject_code: null },
    { event_id: s2.event_id, status: "REJECTED", reject_code: "HMAC_INVALID" },
    { event_id: s3.event_id, status: "DUPLICATE", reject_code: null },
  ]);
  assert.equal(summary.removed, 2);
  assert.equal(summary.rejected, 1);
  assert.equal(await countPendingExitEvents(db), 0);

  const pending = await listPendingExitEvents(db);
  assert.equal(pending.length, 0);

  const rejected = await listRejectedExitEvents(db);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].event_id, s2.event_id);
  assert.equal(rejected[0].reject_code, "HMAC_INVALID");
});
