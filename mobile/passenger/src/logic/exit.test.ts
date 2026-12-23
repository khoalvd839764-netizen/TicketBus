import assert from "node:assert/strict";
import { generateKeyPairSync, sign as nodeSign, verify as nodeVerify } from "node:crypto";
import test from "node:test";
import type { ExitConfirmRequest, ExitConfirmResult, ExitConfirmStatus } from "@ticketbus/api-client";
import {
  Aborted,
  appendSample,
  buildPayload,
  DEFAULT_PARAMS,
  exitSigningText,
  MeasureError,
  nearestStopAfter,
  PENDING_TTL_MS,
  resendPending,
  runExit,
  signExitPayload,
  toServerTime,
  type ExitDeps,
  type Fix,
  type PendingExit,
} from "./exit";

const params = DEFAULT_PARAMS;
const ids = { exitId: "e1", scanOnId: "s1" };
const noSign = async (p: ExitConfirmRequest) => p;
const offline = { problem: { status: 0, code: "NETWORK_ERROR" } };
const answer = (status: ExitConfirmStatus): ExitConfirmResult => ({ status, message: status });

function harness(send: (n: number) => ExitConfirmResult | object, opts: { fix?: (n: number) => Partial<Fix>; abortAtSleep?: number } = {}) {
  let now = Date.parse("2026-12-23T01:00:00Z");
  let measured = 0;
  let sleeps = 0;
  let aborted = false;
  const sent: ExitConfirmRequest[] = [];
  const store = new Map<string, PendingExit>();
  const deps: ExitDeps = {
    measure: async () => {
      measured += 1;
      return { lat: measured, lng: 106, accuracy_m: 8, measured_at: new Date(now).toISOString(), mocked: false, ...opts.fix?.(measured) };
    },
    send: async (p) => {
      sent.push(p);
      const r = send(sent.length);
      if ("problem" in r) throw r;
      return r as ExitConfirmResult;
    },
    sign: async (p) => signExitPayload({ sign: async (_a, text) => ({ signatureBase64: text }) }, "k", p),
    save: async (p) => void store.set(p.payload.exit_id, p),
    drop: async (id) => void store.delete(id),
    sleep: async (ms) => {
      sleeps += 1;
      if (opts.abortAtSleep === sleeps) {
        aborted = true;
        throw new Aborted();
      }
      now += ms;
    },
    now: () => now,
    aborted: () => aborted,
    onPhase: () => {},
  };
  return { deps, sent, store };
}

test("hai lan do that cach nhau dung second_measure_seconds", async () => {
  const h = harness(() => answer("REFUNDED"));
  const end = await runExit(h.deps, params, ids);
  assert.equal(end.kind, "answered");
  const p = h.sent[0];
  assert.deepEqual([p.lat1, p.lat2, p.accuracy1_m, p.is_mocked], [1, 2, 8, false]);
  assert.equal(Date.parse(p.measured_at2) - Date.parse(p.measured_at1), 30_000);
  assert.equal(h.store.size, 0);
});

test("co mocked o bat ky lan do nao thi gui is_mocked", async () => {
  const h = harness(() => answer("REJECTED"), { fix: (n) => ({ mocked: n === 2 }) });
  await runExit(h.deps, params, ids);
  assert.equal(h.sent[0].is_mocked, true);
});

test("sai so qua nguong thi khong gui", async () => {
  const h = harness(() => answer("REFUNDED"), { fix: () => ({ accuracy_m: 80 }) });
  assert.deepEqual(await runExit(h.deps, params, ids), { kind: "measure_failed", problem: "GPS_ACCURACY_LOW" });
  assert.equal(h.sent.length, 0);
});

test("WAITING_BUS: cung exit_id, giu hai lan dau, noi mau, dung sau wait_seconds", async () => {
  const h = harness(() => answer("WAITING_BUS"));
  const end = await runExit(h.deps, params, ids);
  assert.equal(end.kind, "waiting_timeout");
  assert.equal(h.sent.length, 13);
  const last = h.sent[12];
  assert.deepEqual([last.exit_id, last.lat1, last.lat2, last.offline_samples?.length], ["e1", 1, 2, 12]);
  assert.equal(h.store.size, 0);
});

test("mat mang: do du thoi gian cho va giu yeu cau", async () => {
  const h = harness(() => offline);
  assert.equal((await runExit(h.deps, params, ids)).kind, "saved");
  assert.equal(h.store.get("e1")?.payload.offline_samples?.length, 12);
});

test("roi man khi dang dem thi khong gui gi", async () => {
  const h = harness(() => answer("REFUNDED"), { abortAtSleep: 1 });
  assert.equal((await runExit(h.deps, params, ids)).kind, "cancelled");
  assert.equal(h.sent.length + h.store.size, 0);
});

test("roi man khi dang cho xe thi bo, khi mat mang thi giu", async () => {
  const waiting = harness(() => answer("WAITING_BUS"), { abortAtSleep: 2 });
  await runExit(waiting.deps, params, ids);
  assert.equal(waiting.store.size, 0);
  const lost = harness(() => offline, { abortAtSleep: 2 });
  await runExit(lost.deps, params, ids);
  assert.equal(lost.store.size, 1);
});

test("loi 4xx la ket luan, mot lan do hong khi cho thi bo qua", async () => {
  const refused = harness(() => ({ problem: { status: 409, code: "NO_OPEN_BOARDING" } }));
  assert.equal((await runExit(refused.deps, params, ids)).kind, "refused");
  assert.equal(refused.store.size, 0);
  const h = harness((n) => answer(n < 3 ? "WAITING_BUS" : "REFUNDED"), {
    fix: (n) => {
      if (n === 3) throw new MeasureError("GPS_UNAVAILABLE");
      return {};
    },
  });
  assert.equal((await runExit(h.deps, params, ids)).kind, "answered");
});

test("gui lai: giu khi mat mang, bo khi qua 24 gio", async () => {
  const h = harness(() => offline);
  await runExit(h.deps, params, ids);
  const pending = h.store.get("e1")!;
  const at = Date.parse(pending.payload.measured_at2);
  const send = async (p: ExitConfirmRequest) => {
    assert.equal(p, pending.payload);
    return answer("REFUNDED");
  };
  assert.equal((await resendPending(pending, at + 1000, send, noSign)).kind, "answered");
  assert.equal((await resendPending(pending, at + PENDING_TTL_MS + 1, send, noSign)).kind, "expired");
  const fail = async () => Promise.reject(offline);
  assert.equal((await resendPending(pending, at + 1000, fail, noSign)).kind, "kept");
});

test("tram gan nhat chi tinh sau tram len", () => {
  const stops = [1, 2, 3].map((seq) => ({ seq, lat: 10 + seq / 1000, lng: 106 }));
  assert.equal(nearestStopAfter(stops, 1, { lat: 10.001, lng: 106 })?.seq, 2);
  assert.equal(nearestStopAfter(stops, 3, { lat: 10, lng: 106 }), null);
});

const EXIT_ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const fixAt = (lat: number, lng: number, accuracy_m: number, ms: number): Fix => ({
  lat,
  lng,
  accuracy_m,
  measured_at: new Date(ms).toISOString(),
  mocked: false,
});
/** Vector chung với server, chuỗi viết tay. */
const VECTOR =
  "TBEXIT1:0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b||" +
  "10.776900,106.700900,10.0,1766450400000|" +
  "10.776912,106.700888,8.5,1766450430000|0|" +
  "e4aba5c1a1eb00e8f562e438fc1c1bce0fad50b0ae2c441f741abd37065cde9c";

const vectorPayload = () =>
  appendSample(
    buildPayload(
      EXIT_ID,
      null,
      fixAt(10.7769, 106.7009, 10, 1766450400000),
      fixAt(10.776912, 106.700888, 8.5, 1766450430000),
    ),
    fixAt(10.7779, 106.7009, 12, 1766450445000),
  );

test("chuoi ky TBEXIT1 khop vector chung", () => {
  assert.equal(exitSigningText(vectorPayload()), VECTOR);
  const empty = { ...vectorPayload(), offline_samples: undefined };
  assert.ok(exitSigningText(empty).endsWith("|0|e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
});

test("ky that: so gui di da lam tron va chu ky DER kiem duoc", async () => {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const signer = {
    sign: async (_alias: string, text: string) => ({
      signatureBase64: nodeSign("sha256", Buffer.from(text, "utf8"), keys.privateKey).toString("base64"),
    }),
  };
  const raw = vectorPayload();
  const signed = await signExitPayload(signer, "k", { ...raw, lat1: 10.77690000004, accuracy1_m: 10.04, exit_id: EXIT_ID.toUpperCase() });
  assert.deepEqual([signed.lat1, signed.accuracy1_m, signed.exit_id], [10.7769, 10, EXIT_ID]);
  assert.ok(nodeVerify("sha256", Buffer.from(VECTOR, "utf8"), keys.publicKey, Buffer.from(signed.signature!, "base64")));
});

test("them mau thi ky lai truoc khi luu va gui", async () => {
  const h = harness(() => answer("WAITING_BUS"));
  await runExit(h.deps, params, ids);
  for (const p of h.sent) assert.equal(p.signature, exitSigningText(p));
  assert.notEqual(h.sent[0].signature, h.sent[1].signature);
});

test("khong co chuyen: gui scan_on_id null, mat mang thi luu co chu ky", async () => {
  const noTrip = { exitId: "e2", scanOnId: null };
  const h = harness(() => answer("PENDING_OFFLINE_ON"));
  assert.equal((await runExit(h.deps, params, noTrip)).kind, "answered");
  assert.equal(h.sent[0].scan_on_id, null);
  assert.ok(h.sent[0].signature);
  const lost = harness(() => offline);
  assert.equal((await runExit(lost.deps, params, noTrip)).kind, "saved");
  assert.equal(lost.store.get("e2")?.scanOnId, null);
  assert.ok(lost.store.get("e2")?.payload.signature);
});

test("ban luu cu chua co chu ky thi ky truoc khi gui lai", async () => {
  const payload = vectorPayload();
  let sent: ExitConfirmRequest | undefined;
  const out = await resendPending(
    { scanOnId: null, payload },
    Date.parse(payload.measured_at2),
    async (p) => {
      sent = p;
      return answer("REFUNDED");
    },
    async (p) => ({ ...p, signature: "moi-ky" }),
  );
  assert.equal(out.kind, "answered");
  assert.equal(sent?.signature, "moi-ky");
});

test("chinh gio do theo do lech server khi biet", () => {
  const fix = fixAt(1, 2, 3, 1000);
  assert.equal(toServerTime(fix, null, 50_000), fix);
  assert.equal(Date.parse(toServerTime(fix, -5000, 50_000).measured_at), 45_000);
});
