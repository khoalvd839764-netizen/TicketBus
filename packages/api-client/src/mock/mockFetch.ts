import type { ClientKind } from "../types";
import { fail, MockProblem, Reply, type Auth, type Endpoint, type MockScenario } from "./core";
import { adminEndpoints } from "./handlers/admin";
import { authEndpoints, CLIENT_ROLES } from "./handlers/auth";
import { be08Endpoints } from "./handlers/be08";
import { dot8Endpoints } from "./handlers/dot8";
import { dot9Endpoints } from "./handlers/dot9";
import { dot10Endpoints } from "./handlers/dot10";
import { m4Endpoints } from "./handlers/m4";
import { unitEndpoints } from "./handlers/unit";
import { depositEndpoints } from "./handlers/deposit";
import { feedbackEndpoints } from "./handlers/feedback";
import { incidentEndpoints } from "./handlers/incident";
import { qaScheduleEndpoints } from "./handlers/qaSchedule";
import { qaDeviceEndpoints } from "./handlers/qaDevice";
import { qaAttachmentEndpoints } from "./handlers/qaAttachment";
import { qaAccountEndpoints } from "./handlers/qaAccount";
import { qaReportEndpoints } from "./handlers/qaReport";
import { m2Endpoints } from "./handlers/m2";
import { passengerEndpoints, settleTopup } from "./handlers/passenger";
import { posEndpoints } from "./handlers/pos";
import { createState, presetWallet, walletOf, type MockState } from "./state";

export type { MockScenario } from "./core";
export { mockQr } from "./handlers/pos";

export interface MockFetchOptions {
  /** Trạng thái đầu. */
  scenario?: MockScenario;
  /** Độ trễ khi scenario = "slow_server" (mặc định 900 ms, > ngưỡng 700 ms của POS). */
  slowDelayMs?: number;
}

/** Đổi tình huống khi app đang chạy. */
export interface MockControl {
  setScenario(scenario: MockScenario): void;
  setOnline(online: boolean): void;
  setLatency(ms: number): void;
  /** Access token đã cấp hết hạn; refresh vẫn được. */
  expireAccessTokens(): void;
  /** Thu hồi mọi phiên; refresh cũng không được. */
  endSessions(): void;
  setWallet(wallet: { balance?: number; debt?: number }): void;
  /** Theo mã máy hoặc mã yêu cầu; bỏ trống = mọi máy đang chờ. */
  approveDevice(id?: string): void;
  rejectDevice(id?: string, reason?: string): void;
  settleTopup(orderId: string, status: "SUCCEEDED" | "FAILED"): void;
  /** Thu hồi mọi máy POS đang hoạt động. */
  revokeDevice(): void;
  /** Kết quả khi app hỏi lệnh nạp đang chờ; HOLD = giữ PENDING. */
  setTopupOutcome(outcome: "SUCCEEDED" | "FAILED" | "HOLD"): void;
}

export interface MockServer {
  fetch: typeof fetch;
  control: MockControl;
}

export interface MockRouteSpec {
  method: string;
  pattern: string;
  roles: string[];
}

const ENDPOINTS: Endpoint[] = [...authEndpoints, ...passengerEndpoints, ...posEndpoints, ...adminEndpoints, ...m2Endpoints, ...be08Endpoints, ...dot8Endpoints, ...dot9Endpoints, ...dot10Endpoints, ...m4Endpoints, ...unitEndpoints, ...depositEndpoints, ...feedbackEndpoints, ...incidentEndpoints, ...qaScheduleEndpoints, ...qaDeviceEndpoints, ...qaAttachmentEndpoints, ...qaAccountEndpoints, ...qaReportEndpoints];

/** Cùng bảng với phần xử lý, nên danh sách và handler không lệch nhau. */
export const MOCK_ROUTES: MockRouteSpec[] = ENDPOINTS.map(({ method, pattern, roles }) => ({ method, pattern, roles }));

const COMPILED = ENDPOINTS.map((endpoint) => ({
  endpoint,
  regex: new RegExp(`^${endpoint.pattern.replace(/\{\w+\}/g, "([^/]+)")}$`),
  names: [...endpoint.pattern.matchAll(/\{(\w+)\}/g)].map((m) => m[1]),
  // Đường dẫn cố định (vd /devices/approve) được thử trước đường dẫn có tham số.
  depth: endpoint.pattern.split("{").length,
})).sort((a, b) => a.depth - b.depth);

function abortError() {
  return Object.assign(new Error("Aborted"), { name: "AbortError" });
}

function delay(ms: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function authenticate(state: MockState, endpoint: Endpoint, headers: Record<string, string>, path: string): Auth {
  const header = headers.authorization ?? "";
  if (!header.startsWith("Bearer ")) fail(401, "MISSING_TOKEN", "Vui lòng đăng nhập để truy cập.");
  if (state.scenario === "session_expired") fail(401, "SESSION_EXPIRED", "Vui lòng đăng nhập lại.");
  const [kind, sessionId, generation] = header.slice(7).split("|");
  if (kind !== "mock-access" || Number(generation) !== state.accessGeneration) fail(401, "INVALID_TOKEN", "Token không hợp lệ hoặc đã hết hạn.");
  const session = state.sessions.get(sessionId);
  if (!session) fail(401, "SESSION_NOT_FOUND", "Phiên đăng nhập không còn hiệu lực.");
  if (session.revoked) fail(401, "SESSION_REVOKED", "Phiên đăng nhập đã bị thu hồi.");
  const user = state.users.find((u) => u.id === session.user_id)!;
  if (user.status !== "ACTIVE") fail(401, "ACCOUNT_NOT_ACTIVE", "Tài khoản đang bị khóa hoặc chưa được xác nhận.");
  const client: ClientKind = session.client;
  const roles = user.roles.filter((r) => CLIENT_ROLES[client].includes(r.role));
  const has = (...keys: string[]) => roles.some((r) => keys.includes(r.scope ? `${r.role}:${r.scope}` : r.role));
  // Phiên của client khác không gọi được đường dẫn của client này.
  const wrongClient = endpoint.roles.length > 0 && path.split("/")[3] !== client;
  if (wrongClient || (endpoint.roles.length > 0 && !has(...endpoint.roles))) fail(403, "FORBIDDEN", "Bạn không có quyền thực hiện thao tác này.");
  return { user, sessionId, client, roles, has };
}

function respond(state: MockState, method: string, url: URL, init?: RequestInit): Response {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init?.headers as Record<string, string> | undefined) ?? {})) headers[k.toLowerCase()] = v;
  let body: Record<string, unknown> = {};
  try {
    if (typeof init?.body === "string") body = JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const json = (value: unknown, status: number, extraHeaders?: Record<string, string>) =>
    new Response(JSON.stringify(value), {
      status,
      headers: {
        "Content-Type": status >= 400 ? "application/problem+json" : "application/json",
        ...(extraHeaders ?? {}),
      },
    });
  try {
    for (const { endpoint, regex, names } of COMPILED) {
      const match = endpoint.method === method && regex.exec(url.pathname);
      if (!match) continue;
      const needsSession = endpoint.session ?? endpoint.roles.length > 0;
      const bySyncToken = endpoint.syncToken && headers.authorization?.startsWith("Bearer mock-sync|");
      const auth = needsSession && !bySyncToken ? authenticate(state, endpoint, headers, url.pathname) : (undefined as unknown as Auth);
      const out = endpoint.handle({ state, auth, body, headers, query: url.searchParams, params: Object.fromEntries(names.map((n, i) => [n, match[i + 1]])) });
      if (!(out instanceof Reply)) return json(out, 200);
      return out.contentType
        ? new Response(out.body as string, {
            status: out.status,
            headers: { "Content-Type": out.contentType, ...(out.headers ?? {}) },
          })
        : json(out.body, out.status, out.headers);
    }
    fail(404, "NOT_FOUND", `Endpoint không tồn tại: ${method} ${url.pathname}`);
  } catch (err) {
    if (err instanceof MockProblem) return json(err.problem, err.problem.status);
    throw err;
  }
}

export function createMockServer(options: MockFetchOptions = {}): MockServer {
  const state = createState();
  const slowDelayMs = options.slowDelayMs ?? 900;

  function setScenario(scenario: MockScenario) {
    state.scenario = scenario;
    state.online = scenario !== "network_error";
    state.latencyMs = scenario === "slow_server" ? slowDelayMs : 0;
    state.wallets.set(state.passengerId, presetWallet(scenario));
    if (scenario === "device_change_required") {
      state.passengerDevices.set(state.passengerId, { device_id: "pax-dev-old", public_key: "khoa-may-cu" });
    } else {
      state.passengerDevices.delete(state.passengerId);
    }
  }
  setScenario(options.scenario ?? "normal");

  function decide(id: string | undefined, status: "ACTIVE" | "REJECTED", reason: string | null) {
    const deviceId = (id && state.enrollments.get(id)?.device_id) || id;
    const found = state.devices.filter((d) => d.status === "PENDING" && (!deviceId || d.id === deviceId));
    if (id && !found.length) throw new Error(`Không có máy chờ duyệt: ${id}`);
    for (const d of found) {
      Object.assign(d, { status, decision_note: reason, pairing_code: status === "ACTIVE" ? null : d.pairing_code, name: d.name ?? "POS-MOI" });
    }
  }

  const control: MockControl = {
    setScenario,
    setOnline: (online) => {
      state.online = online;
    },
    setLatency: (ms) => {
      state.latencyMs = ms;
    },
    expireAccessTokens: () => {
      state.accessGeneration += 1;
    },
    endSessions: () => {
      for (const s of state.sessions.values()) s.revoked = true;
    },
    setWallet: (wallet) => {
      Object.assign(walletOf(state, state.passengerId), wallet);
    },
    revokeDevice: () => {
      for (const d of state.devices) if (d.kind === "POS" && d.status === "ACTIVE") d.status = "REVOKED";
    },
    approveDevice: (id) => decide(id, "ACTIVE", null),
    rejectDevice: (id, reason = "Không phải máy của đơn vị.") => decide(id, "REJECTED", reason),
    settleTopup: (orderId, status) => {
      settleTopup(state, orderId, status);
    },
    setTopupOutcome: (outcome) => {
      state.topupOutcome = outcome;
    },
  };

  const mockFetch: typeof fetch = async (input, init) => {
    const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    // Mất mạng: server không nhận gì.
    if (!state.online) throw new TypeError("Failed to fetch");
    if (init?.signal?.aborted) throw abortError();
    // Xử lý trước rồi mới trễ: client hết hạn chờ thì yêu cầu vẫn đã được ghi nhận.
    const response = respond(state, (init?.method ?? "GET").toUpperCase(), new URL(rawUrl, "http://mock.ticketbus.local"), init);
    if (state.latencyMs > 0) await delay(state.latencyMs, init?.signal);
    return response;
  };

  return { fetch: mockFetch, control };
}

export function createMockFetch(options: MockFetchOptions = {}): typeof fetch {
  return createMockServer(options).fetch;
}
