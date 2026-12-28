import type { ClientKind, ProblemDetail, RoleGrant } from "../types";
import type { MockState, MockUser } from "./state";

export type MockScenario =
  | "normal"
  | "insufficient_balance"
  | "in_debt"
  | "session_expired"
  | "wrong_company"
  | "slow_server"
  | "network_error"
  | "device_pending"
  | "device_rejected"
  | "not_assigned"
  | "device_change_required";

/** Phiên đã xác thực của yêu cầu đang xử lý. */
export interface Auth {
  user: MockUser;
  sessionId: string;
  client: ClientKind;
  /** Chỉ gồm vai trò hợp với client, như backend. */
  roles: RoleGrant[];
  has(...keys: string[]): boolean;
}

export interface Ctx {
  state: MockState;
  params: Record<string, string>;
  query: URLSearchParams;
  body: Record<string, unknown>;
  headers: Record<string, string>;
  /** Chỉ dùng ở endpoint công khai thì không có. */
  auth: Auth;
}

export interface Endpoint {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  pattern: string;
  /** Vai trò được gọi, ghi như cột "Vai trò" của docs; rỗng = công khai hoặc chỉ cần phiên. */
  roles: string[];
  /** Cần phiên (mặc định: có khi `roles` khác rỗng). */
  session?: boolean;
  /** Nhận thêm sync-token của máy đã thu hồi; khi đó `auth` rỗng. */
  syncToken?: boolean;
  handle: (ctx: Ctx) => unknown;
}

export class MockProblem extends Error {
  constructor(public readonly problem: ProblemDetail) {
    super(problem.detail);
  }
}

export function fail(status: number, code: string, detail: string, extra?: Partial<ProblemDetail>): never {
  throw new MockProblem({ type: "about:blank", title: detail, status, detail, code, ...extra });
}

export function notFound(what = "Bản ghi"): never {
  return fail(404, "NOT_FOUND", `${what} không tồn tại.`);
}

/** Trả về với mã HTTP khác 200, hoặc thân không phải JSON. */
export class Reply {
  constructor(
    public readonly body: unknown,
    public readonly status = 200,
    public readonly contentType?: string,
    public readonly headers?: Record<string, string>,
  ) {}
}

export const created = (body: unknown) => new Reply(body, 201);

export function page<T>(items: T[], query: URLSearchParams): { items: T[]; next_cursor: string | null } {
  const start = Number(query.get("cursor") ?? 0) || 0;
  const limit = Number(query.get("limit") ?? 50) || 50;
  const end = start + limit;
  return { items: items.slice(start, end), next_cursor: end < items.length ? String(end) : null };
}

export const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

export function requireReason(v: unknown): string {
  const reason = str(v);
  if (!reason) fail(400, "REASON_REQUIRED", "Phải ghi lý do.");
  return reason;
}

export function normalizePhone(raw: string): string {
  let cleaned = raw.trim().replace(/[\s-]+/g, "");
  if (cleaned.startsWith("+84")) cleaned = `0${cleaned.slice(3)}`;
  return cleaned;
}

export function requireValidPhone(v: unknown): string {
  const normalized = normalizePhone(str(v));
  if (!/^0\d{9}$/.test(normalized)) {
    fail(422, "PHONE_INVALID", "Số điện thoại phải gồm 10 chữ số và bắt đầu bằng số 0.");
  }
  return normalized;
}

/** Thời gian theo giờ Việt Nam. */
const VN_OFFSET = 7 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
export const now = () => Date.now();
export const iso = (ms: number = now()) => `${new Date(ms + VN_OFFSET).toISOString().slice(0, 19)}+07:00`;
export const vnDay = (offsetDays = 0) => iso(now() + offsetDays * DAY).slice(0, 10);
export const vnAt = (offsetDays: number, time: string) => `${vnDay(offsetDays)}T${time}:00+07:00`;
