import type { ClientKind, RoleGrant, SessionInfo, TokenResponse } from "../../types";
import { sha256Hex } from "../../sha256";
import { fail, iso, notFound, now, Reply, str, type Ctx, type Endpoint } from "../core";
import { maskPhone, nextId, type MockOtp, type MockSession, type MockState, type MockUser } from "../state";

const TRUSTED_BROWSER_TTL_MS = 30 * 86400 * 1000;
const TRUSTED_COOKIE_NAME = "tb_admin_trusted";
const TRUSTED_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
const MAX_TRUSTED_COOKIES = 10;
const ADMIN_ROLES = ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT"];

function randomTrustedToken(): string {
  const bytes = new Uint8Array(32);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

function hashTrustedToken(token: string): string {
  return sha256Hex(`tb-mock-trusted:${token}`);
}

function parseTrustedCookieHeader(cookieHeader: string | undefined): string[] | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    if (name !== TRUSTED_COOKIE_NAME) continue;
    const raw = part.slice(idx + 1).trim();
    if (!raw || raw.length > 4096) return [];
    const out: string[] = [];
    for (const t of raw.split(".")) {
      if (TRUSTED_TOKEN_RE.test(t) && !out.includes(t)) out.push(t);
    }
    return out.slice(-MAX_TRUSTED_COOKIES);
  }
  return null;
}

function activeTrustedCount(s: MockState, userId: string): number {
  const t = now();
  let count = 0;
  for (const b of s.trustedBrowsers.values()) {
    if (b.user_id === userId && b.revoked_at === null && b.expires_at > t) count += 1;
  }
  return count;
}

export function revokeTrustedBrowsers(s: MockState, userId: string, reason: string): number {
  const t = now();
  let count = 0;
  for (const b of s.trustedBrowsers.values()) {
    if (b.user_id === userId && b.revoked_at === null && b.expires_at > t) {
      b.revoked_at = t;
      b.revoked_reason = reason;
      count += 1;
    }
  }
  return count;
}

export const CLIENT_ROLES: Record<ClientKind, string[]> = {
  passenger: ["PASSENGER"],
  pos: ["CREW"],
  counter: ["CASHIER"],
  staff: ["CREW", "CASHIER"],
  admin: ["IT", "MANAGER", "ADMIN"],
};

/** Bản giả lập dùng mã OTP cố định theo mục đích. */
const OTP_CODES: Record<string, string> = { passenger: "123456", admin: "654321", RESET_PASSWORD: "111222", CHANGE_DEVICE: "333444" };

export function createOtp(s: MockState, phone: string, purpose: MockOtp["purpose"], code = OTP_CODES[purpose]) {
  const challenge_id = nextId(s, "otp");
  s.otps.set(challenge_id, { phone, purpose, code, used: false });
  return { challenge_id, expires_in: 300, dev_otp: code };
}

export function verifyOtp(s: MockState, challengeId: unknown, phone: string, purpose: MockOtp["purpose"], code: unknown) {
  const otp = s.otps.get(str(challengeId));
  if (!otp || otp.phone !== phone || otp.purpose !== purpose) fail(400, "OTP_INVALID", "Không tìm thấy yêu cầu OTP phù hợp.");
  if (otp.used) fail(400, "OTP_USED", "Mã OTP này đã được sử dụng.");
  if (str(code) !== otp.code) fail(400, "OTP_WRONG", "Mã OTP không chính xác.");
  otp.used = true;
}

export function sessionInfo(user: MockUser, session: MockSession, roles: RoleGrant[] = user.roles): SessionInfo {
  return {
    session_id: session.id,
    user_id: user.id,
    full_name: user.full_name,
    phone_masked: maskPhone(user.phone),
    roles,
    company_id: user.company_id,
    client: session.client,
    device_label: session.device_label,
    last_seen_at: iso(),
    expires_at: session.expires_at,
  };
}

function tokens(s: MockState, session: MockSession): TokenResponse {
  const user = s.users.find((u) => u.id === session.user_id)!;
  session.refresh_token = nextId(s, `mock-refresh-${session.client}`);
  return {
    access_token: `mock-access|${session.id}|${s.accessGeneration}`,
    refresh_token: session.refresh_token,
    token_type: "bearer",
    expires_in: 900,
    session: sessionInfo(user, session, user.roles.filter((r) => CLIENT_ROLES[session.client].includes(r.role))),
  };
}

export function issueSession(s: MockState, user: MockUser, client: ClientKind, deviceLabel: string): TokenResponse {
  const session: MockSession = {
    id: nextId(s, "sess"),
    user_id: user.id,
    client,
    device_label: deviceLabel,
    refresh_token: "",
    created_at: iso(),
    expires_at: iso(now() + 8 * 3600_000),
    revoked: false,
  };
  s.sessions.set(session.id, session);
  user.last_login_at = iso();
  user.last_login_device = deviceLabel;
  return tokens(s, session);
}

/** Kiểm tài khoản và mật khẩu (mật khẩu nào khác rỗng cũng đúng). */
export function checkCredentials(s: MockState, username: unknown, password: unknown): MockUser {
  const name = str(username);
  const user = s.users.find((u) => u.username === name || u.phone === name);
  if (!user || !str(password)) fail(401, "INVALID_CREDENTIALS", "Tài khoản hoặc mật khẩu không đúng.");
  if (user.status !== "ACTIVE") fail(403, "ACCOUNT_NOT_ACTIVE", "Tài khoản đang bị khóa hoặc chờ xác nhận.");
  return user;
}

export function checkClientRole(user: MockUser, client: ClientKind, extra: string[] = []) {
  if (!user.roles.some((r) => CLIENT_ROLES[client].includes(r.role) || extra.includes(r.role))) {
    fail(403, "CLIENT_ROLE_MISMATCH", `Tài khoản không có quyền đăng nhập ứng dụng ${client}.`);
  }
}

function staffLogin(client: ClientKind, { state, body, headers }: Ctx) {
  const user = checkCredentials(state, body.username, body.password);
  checkClientRole(user, client);
  const label = str(body.device_label) || (client === "admin" ? "Chrome trên Windows" : "POS-08-01");
  let setCookieHeader: string | undefined;
  if (client === "admin") {
    const headerTokens = parseTrustedCookieHeader(headers.cookie);
    const incomingTokens = headerTokens ?? state.trustedBrowserCookieJar;
    const incomingHashes = incomingTokens.map(hashTrustedToken);
    const t = now();
    if (!body.otp_code || !body.challenge_id) {
      const matched = [...state.trustedBrowsers.values()].find(
        (b) => b.user_id === user.id && incomingHashes.includes(b.token_hash) && b.revoked_at === null && b.expires_at > t,
      );
      if (matched) {
        matched.last_used_at = t;
        return issueSession(state, user, client, label);
      }
      return { otp_required: true, ...createOtp(state, user.phone, "LOGIN", OTP_CODES.admin) };
    }
    verifyOtp(state, body.challenge_id, user.phone, "LOGIN", body.otp_code);
    if (body.remember_browser === true) {
      const ownHashes = new Set<string>();
      for (const b of state.trustedBrowsers.values()) {
        if (b.user_id === user.id && incomingHashes.includes(b.token_hash)) {
          ownHashes.add(b.token_hash);
          if (b.revoked_at === null && b.expires_at > t) {
            b.revoked_at = t;
            b.revoked_reason = "REPLACED";
          }
        }
      }
      const kept = incomingTokens.filter((tok, idx) => !ownHashes.has(incomingHashes[idx]));
      const newToken = randomTrustedToken();
      const id = nextId(state, "tb");
      state.trustedBrowsers.set(id, {
        id,
        user_id: user.id,
        token_hash: hashTrustedToken(newToken),
        device_label: label,
        created_at: t,
        last_used_at: t,
        expires_at: t + TRUSTED_BROWSER_TTL_MS,
        revoked_at: null,
        revoked_reason: null,
      });
      const nextJar = [...kept, newToken].slice(-MAX_TRUSTED_COOKIES);
      if (headerTokens === null) state.trustedBrowserCookieJar = nextJar;
      setCookieHeader = `${TRUSTED_COOKIE_NAME}=${nextJar.join(".")}; Path=/api/v1/admin/auth/login; Max-Age=2592000; HttpOnly; SameSite=Strict`;
    }
  }
  const session = issueSession(state, user, client, label);
  return setCookieHeader ? new Reply(session, 200, undefined, { "Set-Cookie": setCookieHeader }) : session;
}

function refresh(client: ClientKind, { state, body }: Ctx) {
  if (state.scenario === "session_expired") fail(401, "SESSION_EXPIRED", "Vui lòng đăng nhập lại.");
  const session = [...state.sessions.values()].find((x) => x.refresh_token === str(body.refresh_token) && x.client === client);
  if (!session) fail(401, "INVALID_REFRESH_TOKEN", "Refresh token không hợp lệ.");
  if (session.revoked) fail(401, "SESSION_REVOKED", "Phiên đăng nhập đã bị thu hồi.");
  if (state.users.find((u) => u.id === session.user_id)?.status !== "ACTIVE") fail(401, "ACCOUNT_NOT_ACTIVE", "Tài khoản đang bị khóa.");
  return tokens(state, session);
}

const logout = ({ state, auth }: Ctx) => {
  state.sessions.get(auth.sessionId)!.revoked = true;
  return { status: "ok" };
};

export const authEndpoints: Endpoint[] = [
  { method: "GET", pattern: "/api/v1/health", roles: [], handle: () => ({ status: "ok", service: "ticketbus-mock", env: "mock", db: "ok" }) },
  { method: "POST", pattern: "/api/v1/passenger/auth/otp/request", roles: [], handle: ({ state, body }) => createOtp(state, str(body.phone), "LOGIN", OTP_CODES.passenger) },
  {
    method: "POST",
    pattern: "/api/v1/passenger/auth/otp/verify",
    roles: [],
    handle: ({ state, body }) => {
      const phone = str(body.phone);
      verifyOtp(state, body.challenge_id, phone, "LOGIN", body.code);
      let user = state.users.find((u) => u.phone === phone);
      if (!user) {
        user = {
          id: nextId(state, "user-pax"), username: null, full_name: null, phone, company_id: null,
          roles: [], status: "ACTIVE", created_by: null, created_at: iso(), last_login_at: null,
          last_login_device: null, week_hours: null, pending_phone: null,
        };
        state.users.push(user);
      }
      if (user.status !== "ACTIVE") fail(403, "ACCOUNT_NOT_ACTIVE", "Tài khoản đang bị khóa.");
      if (!user.roles.some((r) => r.role === "PASSENGER")) user.roles = [...user.roles, { role: "PASSENGER", scope: null }];
      state.passengerId = user.id;
      return issueSession(state, user, "passenger", str(body.device_label) || "Điện thoại");
    },
  },
  { method: "POST", pattern: "/api/v1/admin/auth/login", roles: [], handle: (ctx) => staffLogin("admin", ctx) },
  {
    method: "GET",
    pattern: "/api/v1/admin/auth/trusted-browsers",
    roles: ADMIN_ROLES,
    handle: ({ state, auth }) => ({ count: activeTrustedCount(state, auth.user.id) }),
  },
  {
    method: "DELETE",
    pattern: "/api/v1/admin/auth/trusted-browsers",
    roles: ADMIN_ROLES,
    handle: ({ state, auth }) => ({
      status: "ok",
      revoked_count: revokeTrustedBrowsers(state, auth.user.id, "USER_FORGET_ALL"),
    }),
  },
  ...(["passenger", "pos", "admin"] as const).map<Endpoint>((client) => ({
    method: "POST",
    pattern: `/api/v1/${client}/auth/refresh`,
    roles: [],
    handle: (ctx) => refresh(client, ctx),
  })),
  ...(["passenger", "pos", "admin"] as const).map<Endpoint>((client) => ({
    method: "POST",
    pattern: `/api/v1/${client}/auth/logout`,
    roles: [],
    session: true,
    handle: logout,
  })),
  {
    method: "POST",
    pattern: "/api/v1/auth/password-reset/request",
    roles: [],
    handle: ({ state, body }) => createOtp(state, str(body.phone), "RESET_PASSWORD"),
  },
  {
    method: "POST",
    pattern: "/api/v1/auth/password-reset/confirm",
    roles: [],
    handle: ({ state, body }) => {
      const phone = str(body.phone);
      verifyOtp(state, body.challenge_id, phone, "RESET_PASSWORD", body.code);
      const user = state.users.find((u) => u.phone === phone);
      if (!user) notFound("Tài khoản");
      let revoked = 0;
      for (const x of state.sessions.values()) {
        if (x.user_id === user.id && !x.revoked) {
          x.revoked = true;
          revoked += 1;
        }
      }
      revokeTrustedBrowsers(state, user.id, "PASSWORD_RESET");
      return { status: "ok", revoked_sessions: revoked };
    },
  },
];
