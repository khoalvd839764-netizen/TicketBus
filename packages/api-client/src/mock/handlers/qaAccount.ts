import type {
  ChangePasswordClient,
  ChangePasswordResponse,
  PassengerProfile,
  ResendActivationResponse,
} from "../../types";
import { fail, iso, notFound, now, str, type Endpoint } from "../core";
import { appendUnitAudit, maskPhone, type MockState } from "../state";
import { revokeTrustedBrowsers } from "./auth";
import { mockConcession, unreadNotifications } from "./m2";

const ACTIVATION_COOLDOWN_MS = 60_000;
const ACTIVATION_HOURLY_LIMIT = 5;
const PASSWORD_CHANGE_MAX_FAILS = 5;
const PASSWORD_CHANGE_WINDOW_MS = 15 * 60_000;

const activationSends = new WeakMap<MockState, Map<string, number[]>>();
const passwordOverrides = new WeakMap<MockState, Map<string, string>>();
const passwordFails = new WeakMap<MockState, Map<string, number[]>>();

export function enforceMockActivationRateLimit(state: MockState, userId: string): void {
  const sends = getMap(activationSends, state);
  const t = now();
  const recent = (sends.get(userId) ?? []).filter((ts) => t - ts < 3600_000);
  if (recent.length > 0 && t - recent[recent.length - 1] < ACTIVATION_COOLDOWN_MS) {
    const retry = Math.max(1, Math.ceil((ACTIVATION_COOLDOWN_MS - (t - recent[recent.length - 1])) / 1000));
    fail(429, "RATE_LIMITED", `Vui lòng chờ ${retry} giây trước khi gửi lại.`);
  }
  if (recent.length >= ACTIVATION_HOURLY_LIMIT) {
    fail(429, "RATE_LIMITED", `Chỉ được gửi tối đa ${ACTIVATION_HOURLY_LIMIT} lần trong 1 giờ.`);
  }
  recent.push(t);
  sends.set(userId, recent);
}

function getMap<V>(store: WeakMap<MockState, Map<string, V>>, state: MockState): Map<string, V> {
  let m = store.get(state);
  if (!m) {
    m = new Map();
    store.set(state, m);
  }
  return m;
}

function normalizeName(value: string): string {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("vi");
}

function buildPassengerProfile(state: MockState, user: MockState["users"][number]): PassengerProfile {
  const verified = user.id !== "user-pax-noekyc";
  const device = state.passengerDevices.get(user.id);
  return {
    user_id: user.id,
    full_name: user.full_name,
    phone_masked: maskPhone(user.phone),
    ekyc_verified: verified,
    status: "ACTIVE",
    created_at: user.created_at,
    birth_year: verified ? 2006 : null,
    device: device ? { name: "Điện thoại giả lập", enrolled_at: user.created_at, last_used_at: iso() } : null,
    unread_notifications: unreadNotifications(),
    concession: mockConcession(user.id),
    concession_rules: { student_percent: 50, elderly_min_age: 60, elderly_fare: 0 },
  };
}

const CHANGE_PASSWORD_CLIENTS: ChangePasswordClient[] = ["staff", "admin", "pos", "counter"];

export const qaAccountEndpoints: Endpoint[] = [
  {
    method: "POST",
    pattern: "/api/v1/admin/users/{user_id}/resend-activation",
    roles: ["IT"],
    handle: ({ state, auth, params }): ResendActivationResponse => {
      const user = state.users.find(
        (u) =>
          u.id === params.user_id &&
          u.company_id === auth.user.company_id &&
          u.roles.some((r) => r.role === "CREW" || r.role === "CASHIER") &&
          u.roles.every((r) => r.role === "CREW" || r.role === "CASHIER" || r.role === "PASSENGER"),
      );
      if (!user) notFound("Tài khoản");
      if (user.status !== "PENDING") {
        fail(409, "USER_NOT_PENDING", "Chỉ gửi lại kích hoạt cho tài khoản nhân viên đang chờ kích hoạt (PENDING).");
      }
      enforceMockActivationRateLimit(state, user.id);
      if (user.company_id) {
        appendUnitAudit(state, {
          company_id: user.company_id,
          action: "USER_PASSWORD_RESET_LINK",
          entity: "users",
          actor_name: auth.user.full_name,
          target_name: user.full_name,
          reason: "Gửi lại kích hoạt tài khoản chờ kích hoạt",
          reference: null,
          roles_before: null,
          roles_after: null,
        });
      }
      return { status: "sent", expires_in: 300, resend_after: 60 };
    },
  },
  {
    method: "PATCH",
    pattern: "/api/v1/passenger/me",
    roles: ["PASSENGER"],
    handle: ({ state, auth, body }): PassengerProfile => {
      const clean = str(body.full_name).normalize("NFC").trim().replace(/\s+/g, " ");
      if (clean.length < 2 || clean.length > 100) {
        fail(422, "VALIDATION_ERROR", "Họ tên hiển thị phải từ 2 đến 100 ký tự.");
      }
      const verified = auth.user.id !== "user-pax-noekyc";
      const current = (auth.user.full_name ?? "").trim();
      if (verified && current && normalizeName(clean) !== normalizeName(current)) {
        fail(409, "NAME_LOCKED_BY_EKYC", "Hồ sơ đã định danh CCCD nên không thể đổi sang tên khác với tên trên giấy tờ.");
      }
      if (!(verified && current)) {
        auth.user.full_name = clean;
      }
      return buildPassengerProfile(state, auth.user);
    },
  },
  ...CHANGE_PASSWORD_CLIENTS.map<Endpoint>((client) => ({
    method: "POST",
    pattern: `/api/v1/${client}/auth/change-password`,
    roles: [],
    session: true,
    handle: ({ state, auth, body }): ChangePasswordResponse => {
      if (auth.client !== client) fail(403, "FORBIDDEN", "Phiên hiện tại không khớp loại ứng dụng.");
      const oldPassword = typeof body.old_password === "string" ? body.old_password : "";
      const newPassword = typeof body.new_password === "string" ? body.new_password : "";
      if (!oldPassword || newPassword.length < 8) {
        fail(422, "VALIDATION_ERROR", "Mật khẩu mới phải có ít nhất 8 ký tự.");
      }
      const fails = getMap(passwordFails, state);
      const t = now();
      const recentFails = (fails.get(auth.user.id) ?? []).filter((ts) => t - ts < PASSWORD_CHANGE_WINDOW_MS);
      if (recentFails.length >= PASSWORD_CHANGE_MAX_FAILS) {
        fail(429, "RATE_LIMITED", "Bạn đã nhập sai mật khẩu cũ quá nhiều lần. Vui lòng thử lại sau.");
      }
      const saved = getMap(passwordOverrides, state).get(auth.user.id);
      if (saved !== undefined && oldPassword !== saved) {
        recentFails.push(t);
        fails.set(auth.user.id, recentFails);
        fail(400, "WRONG_OLD_PASSWORD", "Mật khẩu hiện tại không chính xác.");
      }
      if (newPassword === oldPassword) {
        fail(422, "PASSWORD_SAME_AS_OLD", "Mật khẩu mới phải khác mật khẩu hiện tại.");
      }
      getMap(passwordOverrides, state).set(auth.user.id, newPassword);
      fails.delete(auth.user.id);
      let revoked = 0;
      for (const s of state.sessions.values()) {
        if (s.user_id === auth.user.id && !s.revoked) {
          s.revoked = true;
          revoked += 1;
        }
      }
      revokeTrustedBrowsers(state, auth.user.id, "PASSWORD_CHANGE");
      return { status: "ok", revoked_sessions: revoked, relogin_required: true };
    },
  })),
];
