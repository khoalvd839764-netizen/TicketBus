import assert from "node:assert/strict";
import test from "node:test";
import { createApiClient, type AuthTokens } from "../src";
import { code, passenger, pos, scan } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const err = (status: number, c: string) => json({ type: "about:blank", title: c, status, detail: c, code: c }, status);
const tokens = (n: number) => ({ access_token: `a${n}`, refresh_token: `r${n}`, token_type: "bearer", expires_in: 900, session: {} });

/** Server giả: access "a1" đã hết hạn, "a2" còn hạn; refresh do test quyết định. */
function server(refresh: () => Response | Promise<Response>, seen: string[] = []): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    const auth = (init?.headers as Record<string, string>)?.Authorization ?? "";
    seen.push(`${url.replace("http://x", "")} ${auth}`.trim());
    if (url.endsWith("/auth/refresh")) return refresh();
    if (url.endsWith("/auth/otp/verify")) return json(tokens(1));
    if (url.endsWith("/auth/logout")) return auth === "Bearer a2" ? json({ status: "ok" }) : err(401, "INVALID_TOKEN");
    return auth === "Bearer a2" ? json({ items: [], next_cursor: null }) : err(401, "INVALID_TOKEN");
  };
}

async function loggedIn(fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) {
  const api = createApiClient({ baseUrl: "http://x", mode: "real", client: "passenger", fetchImpl, ...extra });
  await api.verifyPassengerOtp("0910000001", "c", "123456");
  return api;
}

for (const [name, refresh, expected] of [
  ["mat mang", () => Promise.reject(new TypeError("offline")), "NETWORK_ERROR"],
  ["5xx", () => err(503, "UNAVAILABLE"), "UNAVAILABLE"],
] as const) {
  test(`A1 refresh ${name}: giu token, nem loi do, khong bao mat phien`, async () => {
    let invalid = 0;
    const seen: string[] = [];
    const api = await loggedIn(server(refresh, seen), { onSessionInvalid: () => (invalid += 1) });
    await assert.rejects(() => api.listPassengerTrips(), code(expected));
    assert.equal(invalid, 0);
    seen.length = 0;
    await assert.rejects(() => api.listPassengerTrips(), code(expected));
    assert.match(seen[0], /Bearer a1$/);
  });
}

test("A1 goi song song chi refresh mot lan, 401 ve muon chi thu lai", async () => {
  let refreshes = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const base = server(() => {
    refreshes += 1;
    return json(tokens(2));
  });
  const fetchImpl: typeof fetch = async (input, init) => {
    const slow = String(input).includes("/wallet/") && (init?.headers as any)?.Authorization === "Bearer a1";
    if (slow) await gate;
    return base(input, init);
  };
  const api = await loggedIn(fetchImpl);
  const late = api.listWalletTransactions();
  await api.listPassengerTrips();
  release();
  await late;
  assert.equal(refreshes, 1);
});

test("A2 dang xuat xoa token trong bo nho", async () => {
  const seen: string[] = [];
  const api = await loggedIn(server(() => json(tokens(2)), seen));
  await api.logout("passenger");
  seen.length = 0;
  await assert.rejects(() => api.listPassengerTrips());
  assert.equal(seen.join("|"), "/api/v1/passenger/trips");
});

test("A2 dang xuat van bi 401 thi cung xoa token", async () => {
  const seen: string[] = [];
  const base = server(() => json(tokens(2)), seen);
  const api = await loggedIn(async (input, init) => (String(input).endsWith("/logout") ? err(401, "SESSION_REVOKED") : base(input, init)));
  await assert.rejects(() => api.logout("passenger"), code("SESSION_REVOKED"));
  seen.length = 0;
  await assert.rejects(() => api.listPassengerTrips());
  assert.equal(seen[0], "/api/v1/passenger/trips");
});

test("A2 mat phien xoa token trong bo nho", async () => {
  const seen: string[] = [];
  const api = await loggedIn(server(() => err(401, "SESSION_REVOKED"), seen));
  await assert.rejects(() => api.listPassengerTrips(), code("SESSION_REVOKED"));
  seen.length = 0;
  await assert.rejects(() => api.listPassengerTrips());
  assert.equal(seen.join("|"), "/api/v1/passenger/trips");
});

test("A2 getTokens tra null thi khong roi ve bo nho", async () => {
  let store: AuthTokens | null = { access_token: "a2", refresh_token: "r2" };
  const seen: string[] = [];
  const api = await loggedIn(server(() => json(tokens(2)), seen), { getTokens: () => store });
  store = null;
  seen.length = 0;
  await assert.rejects(() => api.listPassengerTrips());
  assert.equal(seen.join("|"), "/api/v1/passenger/trips");
});

/** fetch treo cho tới khi bị hủy. */
const hang: typeof fetch = (_i, init) =>
  new Promise((_r, reject) => {
    init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("Aborted"), { name: "AbortError" })));
  });

async function elapsed(run: () => Promise<unknown>, expected: string): Promise<number> {
  const start = Date.now();
  const guard = new Promise((_r, reject) => setTimeout(() => reject(new Error("khong het han")), 3500).unref());
  await assert.rejects(() => Promise.race([run(), guard]), code(expected));
  return Date.now() - start;
}

test("A3 co han cho mac dinh chung", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const api = createApiClient({ baseUrl: "http://x", mode: "real", fetchImpl: hang });
  const call = assert.rejects(() => api.health(), code("TIMEOUT_ERROR"));
  await new Promise((r) => setImmediate(r));
  t.mock.timers.tick(15000);
  await call;
});

test("A3 gui su kien POS mac dinh 2 giay va ghi de duoc", async () => {
  const api = createApiClient({ baseUrl: "http://x", mode: "real", fetchImpl: hang, timeoutMs: 100 });
  const ms = await elapsed(() => api.syncPosEvents([]), "TIMEOUT_ERROR");
  assert.ok(ms >= 1900 && ms < 3000, `${ms}`);
  const short = await elapsed(() => (api as any).syncPosEvents([], { timeoutMs: 50 }), "TIMEOUT_ERROR");
  assert.ok(short < 500, `${short}`);
});

test("A3 han cho bao ca luc doc than phan hoi", async () => {
  const fetchImpl: typeof fetch = async () => new Response(new ReadableStream({ start() {} }), { status: 200 });
  const api = createApiClient({ baseUrl: "http://x", mode: "real", fetchImpl, timeoutMs: 100 });
  await elapsed(() => api.health(), "TIMEOUT_ERROR");
});

test("C7 dieu khien ban gia lap khi dang chay", async () => {
  assert.ok("mock" in createApiClient({ baseUrl: "http://x", mode: "real" }));
  assert.equal((createApiClient({ baseUrl: "http://x", mode: "real" }) as any).mock, null);
  let invalid = 0;
  const api = (await passenger({ onSessionInvalid: () => (invalid += 1) })) as any;
  api.mock.setOnline(false);
  await assert.rejects(() => api.getPassengerHome(), code("NETWORK_ERROR"));
  api.mock.setOnline(true);
  api.mock.expireAccessTokens();
  await api.getPassengerHome();
  assert.equal(invalid, 0);
  api.mock.setWallet({ balance: 1234, debt: 0 });
  assert.equal((await api.getPassengerHome()).balance, 1234);
  api.mock.setScenario("in_debt");
  assert.ok((await api.getPassengerHome()).debt);
  api.mock.setScenario("normal");
  api.mock.endSessions();
  await assert.rejects(() => api.getPassengerHome(), code("SESSION_REVOKED"));
  assert.equal(invalid, 1);
});

test("C7 server cham: xu ly truoc roi moi tre, gui lai nhan DUPLICATE; mat mang khong xu ly", async () => {
  const p = (await pos()) as any;
  p.mock.setLatency(300);
  const ev = scan("evt-slow-1");
  await assert.rejects(() => p.syncPosEvents([ev], { timeoutMs: 50 }), code("TIMEOUT_ERROR"));
  p.mock.setLatency(0);
  const again = await p.syncPosEvents([ev]);
  assert.equal(again.acks[0].status, "DUPLICATE");
  assert.equal(again.acks[0].scan.result, "GREEN");
  const ev2 = scan("evt-off-1", { trip_id: "trip-off" });
  p.mock.setOnline(false);
  await assert.rejects(() => p.syncPosEvents([ev2]), code("NETWORK_ERROR"));
  p.mock.setOnline(true);
  assert.equal((await p.syncPosEvents([ev2])).acks[0].status, "ACCEPTED");
});
