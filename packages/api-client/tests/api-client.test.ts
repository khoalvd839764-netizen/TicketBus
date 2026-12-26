import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  ApiError,
  createApiClient,
  MOCK_ROUTES,
  type PosEvent,
  type SignedEvent,
  type TokenResponse,
} from "../src";
import { passenger } from "./helpers";
import { admin, pos, posProof } from "./helpers";

function signMockEvent(event: PosEvent): SignedEvent {
  return {
    payload: JSON.stringify(event),
    prev_hmac: null,
    hmac: "bW9jay1obWFj",
  };
}

function makeScanEvent(eventId: string, overrides: Partial<Extract<PosEvent, { kind: "SCAN" }>> = {}): PosEvent {
  return {
    event_id: eventId,
    seq: 1,
    shift_id: "shift-mock-001",
    trip_id: "trip-mock-001",
    occurred_at: Date.now(),
    kind: "SCAN",
    tap: "ON",
    lat: 10.77,
    lng: 106.7,
    stop_seq: 1,
    stop_source: "GPS",
    mode: "ONLINE",
    pos_result: null,
    method: "QR",
    qr: "mock-qr-payload",
    ...overrides,
  } as PosEvent;
}

test("Docs: moc-1.md du trong MOCK_ROUTES, moc-4.md du trong MOCK_ROUTES, moi route gia lap co trong moc-1, moc-2-3 hoac moc-4", () => {
  const repoRoot = path.resolve(__dirname, "../../../../../..");
  const rows = (name: string) => {
    const content = fs.readFileSync(path.join(repoRoot, "docs/06-api", name), "utf8");
    const rowRegex = /^\|\s*(GET|POST|PUT|PATCH|DELETE)\s*\|\s*`([^`]+)`\s*\|/gm;
    // Docs ghi kèm tham số truy vấn (?trip_id=), bảng định tuyến chỉ có đường dẫn
    return new Set(Array.from(content.matchAll(rowRegex), (m) => `${m[1]} ${m[2].split("?")[0]}`));
  };
  const docEndpoints = rows("moc-1.md");
  // Mốc 2–3 chỉ giả lập phần app đã làm, nên không đòi đủ
  const later = rows("moc-2-3.md");
  const m4 = rows("moc-4.md");

  const mockEndpoints = new Set(MOCK_ROUTES.map((r) => `${r.method} ${r.pattern}`));

  const missingInMock = [...docEndpoints, ...m4].filter((e) => !mockEndpoints.has(e)).sort();
  const extraInMock = Array.from(mockEndpoints).filter((e) => !docEndpoints.has(e) && !later.has(e) && !m4.has(e)).sort();

  assert.deepEqual(missingInMock, [], `Thieu trong MOCK_ROUTES: ${missingInMock.join(", ")}`);
  assert.deepEqual(extraInMock, [], `Du trong MOCK_ROUTES (khong co trong docs): ${extraInMock.join(", ")}`);
});

test("Tuyen va tram doc tu data/processed/seed_routes.json", async () => {
  const api = createApiClient({ baseUrl: "http://mock.local", mode: "mock" });
  const routes = await api.listPublicRoutes();
  const refs = routes.items.map((r) => r.ref).sort();
  assert.deepEqual(refs, ["01", "08", "150", "19", "53"]);

  const detail = await api.getPublicRoute("route-150");
  assert.equal(detail.fare_mode, "STOP_COUNT");
  assert.ok(detail.directions.length === 2);
  assert.ok(detail.directions[0].stops.length > 40);
});

test("Ca cho nop tien: khong tra so phai nop hay so ve le truoc khi nhap received_cash", async () => {
  const api = await admin("ql.samco1");
  const page = await api.listAdminShifts({ status: "CLOSED" });
  assert.ok(page.items.length >= 1);

  const awaiting = page.items[0] as unknown as Record<string, unknown>;
  for (const forbidden of ["expected_cash", "cash_collected", "cash_to_hand_in", "ticket_count", "counts"]) {
    assert.equal(forbidden in awaiting, false, `AwaitingCashShift khong duoc chua ${forbidden}`);
  }

  const settled = await api.receiveAdminShiftCash(String(awaiting.id), { received_cash: 65000 });
  assert.equal(settled.status, "DISCREPANCY");
  assert.equal(settled.expected_cash, 70000);
  assert.equal(settled.ticket_count, 10);
  assert.equal(settled.difference, -5000);
});

test("Quet Do va mien ve deu la ket qua nghiep vu HTTP 200, khong nem loi mang", async () => {
  const lowApi = await pos({ mockScenario: "insufficient_balance" });
  const lowRes = await lowApi.syncPosEvents([signMockEvent(makeScanEvent("evt-low-1"))]);
  assert.equal(lowRes.acks[0].scan?.result, "RED");
  assert.equal(lowRes.acks[0].scan?.code, "INSUFFICIENT_BALANCE");

  const debtApi = await pos({ mockScenario: "in_debt" });
  const debtRes = await debtApi.syncPosEvents([signMockEvent(makeScanEvent("evt-debt-1"))]);
  assert.equal(debtRes.acks[0].scan?.result, "RED");
  assert.equal(debtRes.acks[0].scan?.code, "IN_DEBT");

  const normalApi = await pos();
  const yellowRes = await normalApi.syncPosEvents([
    signMockEvent(
      makeScanEvent("evt-yellow-1", {
        method: "MANUAL_FREE",
        manual_reason: "UNDER_AGE",
      } as Partial<Extract<PosEvent, { kind: "SCAN" }>>),
    ),
  ]);
  // Miễn vé thủ công là Xanh, 0đ (docs/04-functions/scan-ticket.md).
  assert.equal(yellowRes.acks[0].scan?.result, "GREEN");
  assert.equal(yellowRes.acks[0].scan?.fare_charged, 0);
});

test("Gui lai cung event_id tra ket qua cu (DUPLICATE), khong tru tien lan hai", async () => {
  const api = await pos();
  const ev = signMockEvent(makeScanEvent("evt-idem-001"));

  const first = await api.syncPosEvents([ev]);
  assert.equal(first.acks[0].status, "ACCEPTED");
  assert.equal(first.acks[0].scan?.fare_charged, 7000);

  const second = await api.syncPosEvents([ev]);
  assert.equal(second.acks[0].status, "DUPLICATE");
  assert.deepEqual(second.acks[0].scan, first.acks[0].scan);
});

test("May POS chua duyet khong nhan token, chung chi hay khoa HMAC / cccd_hash_key", async () => {
  const api = createApiClient({ baseUrl: "http://mock.local", mode: "mock", mockScenario: "device_pending" });
  const res = await api.posLogin({
    username: "soatve.08",
    password: "secret",
    device: await posProof(api),
  });
  assert.equal(res.device_status, "PENDING");
  const raw = res as unknown as Record<string, unknown>;
  for (const forbidden of ["access_token", "refresh_token", "certificate", "hmac_key", "cccd_hash_key"]) {
    assert.equal(forbidden in raw, false, `May PENDING khong duoc nhan ${forbidden}`);
  }
});

test("API cua POS khong tra so du, ten hay so dien thoai khach", async () => {
  const api = await pos();
  const sync = await api.syncPosEvents([signMockEvent(makeScanEvent("evt-priv-001"))]);
  const scanJson = JSON.stringify(sync.acks[0].scan);
  for (const forbidden of ["balance", "full_name", "phone", "phone_masked"]) {
    assert.equal(scanJson.includes(`"${forbidden}"`), false, `ScanResult khong duoc chua ${forbidden}`);
  }
});

test("POST /admin/users tu choi truong password (422)", async () => {
  const api = await admin("admin1");
  await assert.rejects(
    () =>
      api.createAdminUser({
        phone: "0912345678",
        full_name: "Test User",
        roles: [{ role: "CREW", scope: null }],
        password: "ShouldBeRejected!",
      } as never),
    (err: unknown) => err instanceof ApiError && err.problem.status === 422,
  );
});

test("Tu dong lam moi token khi 401 va thu lai request thanh cong", async () => {
  let refreshCalls = 0;
  let updated: TokenResponse | null = null;
  let currentAccess = "expired-token";

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith("/api/v1/admin/auth/refresh")) {
      refreshCalls += 1;
      return new Response(
        JSON.stringify({
          access_token: "fresh-token",
          refresh_token: "fresh-refresh",
          token_type: "bearer",
          expires_in: 900,
          session: {
            session_id: "s1",
            user_id: "u1",
            full_name: "Admin",
            phone_masked: "*******001",
            roles: [{ role: "ADMIN", scope: null }],
            company_id: null,
            client: "admin",
            device_label: null,
            last_seen_at: new Date().toISOString(),
            expires_at: new Date().toISOString(),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
    if (auth === "Bearer fresh-token") {
      return new Response(JSON.stringify({ items: [], next_cursor: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({ type: "about:blank", title: "Unauthorized", status: 401, detail: "expired", code: "SESSION_EXPIRED" }),
      { status: 401, headers: { "Content-Type": "application/problem+json" } },
    );
  };

  const api = createApiClient({
    baseUrl: "http://mock.local",
    mode: "real",
    client: "admin",
    fetchImpl: fakeFetch,
    getTokens: () => ({ access_token: currentAccess, refresh_token: "old-refresh" }),
    onTokensUpdated: (t) => {
      updated = t;
      currentAccess = t.access_token;
    },
  });

  const [r1, r2] = await Promise.all([api.listAdminUsers(), api.listAdminSessions()]);
  assert.deepEqual(r1.items, []);
  assert.deepEqual(r2.items, []);
  assert.equal(refreshCalls, 1);
  assert.equal((updated as TokenResponse | null)?.access_token, "fresh-token");
});

test("Cac ca loi: het phien, sai don vi, server cham, mat mang", async () => {
  let invalidated = false;
  const expiredApi = createApiClient({
    baseUrl: "http://mock.local",
    mode: "mock",
    client: "admin",
    mockScenario: "session_expired",
    getTokens: () => ({ access_token: "old", refresh_token: "old-r" }),
    onSessionInvalid: () => {
      invalidated = true;
    },
  });
  await assert.rejects(
    () => expiredApi.listAdminUsers(),
    (err: unknown) => err instanceof ApiError && err.problem.code === "SESSION_EXPIRED",
  );
  assert.equal(invalidated, true);

  const wrongCoApi = createApiClient({ baseUrl: "http://mock.local", mode: "mock", mockScenario: "wrong_company" });
  const unit = await admin("it.samco", { mockScenario: "wrong_company" });
  await assert.rejects(
    () => unit.getAdminUser("user-htx-crew1"),
    (err: unknown) => err instanceof ApiError && err.problem.status === 404,
  );
  const proof = await posProof(wrongCoApi);
  await assert.rejects(
    () => wrongCoApi.posLogin({ username: "soatve.08", password: "secret", device: proof }),
    (err: unknown) => err instanceof ApiError && err.problem.code === "COMPANY_MISMATCH",
  );

  const slowApi = createApiClient({
    baseUrl: "http://mock.local",
    mode: "mock",
    mockScenario: "slow_server",
    timeoutMs: 700,
    mockSlowDelayMs: 900,
  });
  await assert.rejects(
    () => slowApi.health(),
    (err: unknown) => err instanceof ApiError && err.problem.code === "TIMEOUT_ERROR",
  );

  const offlineApi = createApiClient({ baseUrl: "http://mock.local", mode: "mock", mockScenario: "network_error" });
  await assert.rejects(
    () => offlineApi.health(),
    (err: unknown) => err instanceof ApiError && err.problem.code === "NETWORK_ERROR",
  );
});

test("mock moc 4: hoi lai tin hieu, duong tuyen va loc dia diem theo tu khoa khong dau", async () => {
  const api = createApiClient({ baseUrl: "http://mock.local", mode: "mock" });
  const names = async (q: string) => (await api.searchPlaces({ q })).items.map((p) => p.name);
  assert.deepEqual(await names("cho ben thanh"), ["Chợ Bến Thành"]);
  assert.deepEqual(await names("BENH VIEN"), ["Bệnh viện Chợ Rẫy"]);
  assert.deepEqual(await names("xyzxyz"), []);
  const rider = await passenger();
  const sent = await rider.createExitSignal({ signal_id: "sig-test", scan_on_id: "scan-test" });
  assert.equal((await rider.getExitSignal(sent.signal_id)).signal_id, sent.signal_id);
  const at = { lat: 10.77, lng: 106.7 };
  const asked = await rider.createPickup({ request_id: "p1", route_id: "r", direction: "OUT", from_seq: 1, to_seq: 2, ...at, accuracy_m: 5 });
  assert.equal((await rider.getPickup(asked.request_id)).status, "OPEN");
  assert.equal((await rider.closePickup(asked.request_id, "BOARDED")).status, "BOARDED");
  assert.equal((await api.getWalkRoute({ from: at, to: { lat: 10.771, lng: 106.701 } })).steps.at(-1)!.turn, "arrive");
  assert.equal((await api.getRouteShape("route-150", "OUT")).route_id, "route-150");
});
