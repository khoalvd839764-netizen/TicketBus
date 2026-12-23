import assert from "node:assert/strict";
import test from "node:test";
import { evaluateOfflineExitTap } from "./exitReader";

test("dau doc cua ra offline: quet lan dau tra Xanh va xep hang doi, khong bao gio tra Do", () => {
  const recent = new Map<string, number>();
  const r = evaluateOfflineExitTap(
    { event_id: "e1", method: "NFC", card_uid: "NFC-1", stop_seq: 7, scanned_at: new Date().toISOString() },
    recent,
    1_000_000,
  );
  assert.equal(r.queued, true);
  assert.equal(r.response.result, "GREEN");
  assert.equal(r.response.mode, "PENDING");
});

test("dau doc cua ra offline: quet lai trong 10 phut tra Vang khong xep trung", () => {
  const recent = new Map<string, number>();
  evaluateOfflineExitTap(
    { event_id: "e1", method: "NFC", card_uid: "NFC-1", stop_seq: 7, scanned_at: new Date().toISOString() },
    recent,
    1_000_000,
  );
  const r2 = evaluateOfflineExitTap(
    { event_id: "e2", method: "NFC", card_uid: "NFC-1", stop_seq: 7, scanned_at: new Date().toISOString() },
    recent,
    1_060_000,
  );
  assert.equal(r2.queued, false);
  assert.equal(r2.response.result, "YELLOW");
});
