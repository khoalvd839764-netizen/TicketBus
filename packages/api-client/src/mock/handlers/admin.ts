import type { AdminAssignment, AdminDevice, AdminShift, AdminUser, CompanyAttention, CompanyAttentionItem, ReportKind, ReportRows, RoleGrant, SettledShift } from "../../types";
import { created, fail, iso, notFound, now, page, Reply, requireReason, requireValidPhone, str, vnAt, vnDay, type Ctx, type Endpoint } from "../core";
import { COMPANY_NAMES, companyIdFor, getRouteDetail, getRouteRef, SEED_ROUTES } from "../routes";
import {
  appendUnitAudit,
  blockedItems,
  companyRef,
  maskPhone,
  nextId,
  walletOf,
  type CompanyId,
  type MockDevice,
  type MockShift,
  type MockState,
  type MockUser,
} from "../state";
import { sessionInfo } from "./auth";
import { summarizeMockPendingChanges } from "./be08";
import {
  getMockCompanyMeta,
  getMockDispatchForDate,
  getMockPendingAbsences,
  getMockPendingPayAdjustments,
} from "./dot8";
import { listOpenMockFeedback } from "./feedback";
import { countOpenMockIncidents, listOpenMockIncidents } from "./incident";

const COMPANY = ["MANAGER:COMPANY"];
const MANAGERS = ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"];
const UNIT_ROLES = ["IT", "MANAGER:COMPANY"];
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function omit<T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) delete copy[key];
  return copy;
}

const isGlobal = ({ auth }: Ctx) => auth.has("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE");
/** Bản ghi của đơn vị khác coi như không tồn tại. */
const inScope = (ctx: Ctx, companyId: string | null) => isGlobal(ctx) || companyId === ctx.auth.user.company_id;

const isManagement = (u: MockUser) => u.roles.some((r) => r.role === "ADMIN" || r.role === "MANAGER" || r.role === "IT");
const isStaff = (u: MockUser) => u.roles.some((r) => r.role === "CREW" || r.role === "CASHIER");

function visibleUsers(ctx: Ctx): MockUser[] {
  return ctx.state.users.filter((u) => {
    if (ctx.auth.has("ADMIN")) return isManagement(u);
    if (ctx.auth.has("MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")) return isStaff(u) || isManagement(u);
    return isStaff(u) && u.company_id === ctx.auth.user.company_id;
  });
}

const findUser = (ctx: Ctx): MockUser => visibleUsers(ctx).find((u) => u.id === ctx.params.user_id) ?? notFound("Tài khoản");

const isItOnly = (ctx: Ctx) => ctx.auth.has("IT") && !ctx.auth.has("ADMIN");

const serializeUser = (u: MockUser, hideWeekHours = false): AdminUser => ({
  id: u.id,
  full_name: u.full_name,
  username: u.username,
  phone: maskPhone(u.phone),
  pending_phone: u.pending_phone ? maskPhone(u.pending_phone.phone) : null,
  pending_phone_requested_by_name: u.pending_phone?.by ?? null,
  pending_phone_requested_at: u.pending_phone?.at ?? null,
  company_id: u.company_id,
  company_name: companyRef(u.company_id)?.name ?? null,
  roles: u.roles.filter((r) => r.role !== "PASSENGER"),
  status: u.status,
  created_at: u.created_at,
  created_by: u.created_by,
  last_login_at: u.last_login_at,
  last_login_device: u.last_login_device,
  week_hours: hideWeekHours ? null : u.week_hours,
});

const matches = (q: string | null, ...fields: Array<string | null>) =>
  !q || fields.some((f) => f?.toLocaleLowerCase("vi").includes(q.toLocaleLowerCase("vi")));

function revokeSessions(state: MockState, userId: string) {
  for (const s of state.sessions.values()) if (s.user_id === userId) s.revoked = true;
}

function offboardCheck(state: MockState, user: MockUser) {
  const shifts = state.shifts.filter((s) => s.user_id === user.id);
  const unsettled = shifts.filter((s) => s.status === "CLOSED" || (s.status === "DISCREPANCY" && !s.resolved));
  const onDevice = [...state.sessions.values()].some((s) => s.user_id === user.id && !s.revoked && (s.client === "pos" || s.client === "counter"));
  const conditions = [
    { code: "NO_OPEN_SHIFT", ok: !shifts.some((s) => s.status === "OPEN"), detail: null },
    { code: "SHIFTS_SETTLED", ok: unsettled.length === 0, detail: unsettled.length ? `Còn ${unsettled.length} ca chưa đối soát xong.` : null },
    { code: "SIGNED_OUT_OF_DEVICES", ok: !onDevice, detail: null },
  ];
  return { can_offboard: conditions.every((c) => c.ok), conditions };
}

function createUser({ state, body, auth }: Ctx) {
  if ("password" in body) fail(422, "VALIDATION_ERROR", "Không được truyền password khi tạo tài khoản.");
  const roles = Array.isArray(body.roles) ? (body.roles as RoleGrant[]) : [];
  const names = roles.map((r) => r.role);
  if (!roles.length) fail(400, "ROLES_REQUIRED", "Phải gán ít nhất một vai trò.");
  if (new Set(names).size > 1 && !names.every((r) => r === "CREW" || r === "CASHIER")) {
    fail(400, "INVALID_ROLE_COMBINATION", "Chỉ được kiêm CREW và CASHIER.");
  }
  let company = (str(body.company_id) || null) as CompanyId | null;
  let status: MockUser["status"] = "ACTIVE";
  if (auth.has("IT")) {
    if (!names.every((r) => r === "CREW" || r === "CASHIER")) fail(403, "IT_ROLE_LIMIT", "IT đơn vị chỉ được tạo CREW hoặc CASHIER.");
    company = auth.user.company_id;
  } else {
    if (!names.every((r) => r === "MANAGER" || r === "IT" || r === "ADMIN")) fail(403, "ADMIN_ROLE_LIMIT", "Nhân viên do IT đơn vị tạo.");
    const inCompany = roles.some((r) => r.role === "IT" || (r.role === "MANAGER" && r.scope === "COMPANY"));
    if (inCompany && !company) fail(400, "COMPANY_REQUIRED", "Phải chọn đơn vị vận tải.");
    if (!inCompany && company) fail(400, "COMPANY_NOT_ALLOWED", "Vai trò này không thuộc đơn vị nào.");
    if (company && !COMPANY_NAMES[company]) notFound("Đơn vị");
    if (roles.some((r) => r.role === "ADMIN" || r.scope === "CENTER_OPS" || r.scope === "CENTER_CARE")) status = "PENDING";
  }
  const phone = requireValidPhone(body.phone);
  const existing = state.users.find((u) => u.phone === phone);
  const hideHours = auth.has("IT") && !auth.has("ADMIN");
  if (existing) {
    if (existing.company_id && !isGlobal({ auth } as Ctx) && existing.company_id !== company) {
      fail(409, "PHONE_IN_OTHER_COMPANY", "Số này đang thuộc đơn vị khác, cần đơn vị cũ cho nghỉ việc trước.");
    }
    if (existing.company_id || existing.roles.some((r) => r.role !== "PASSENGER") || !auth.has("IT")) {
      fail(409, "PHONE_EXISTS", "Số điện thoại đã được đăng ký.");
    }
    existing.company_id = company;
    existing.roles = [...existing.roles, ...roles];
    if (company) {
      appendUnitAudit(state, {
        company_id: company,
        action: "USER_JOIN_COMPANY",
        entity: "users",
        actor_name: auth.user.full_name,
        target_name: existing.full_name,
        reason: null,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return created(serializeUser(existing, hideHours));
  }
  const user: MockUser = {
    id: nextId(state, "user"),
    username: str(body.username) || null,
    full_name: str(body.full_name) || null,
    phone,
    company_id: company,
    roles,
    status,
    created_by: auth.user.id,
    created_at: iso(),
    last_login_at: null,
    last_login_device: null,
    week_hours: auth.has("IT") ? 0 : null,
    pending_phone: null,
  };
  state.users.push(user);
  if (company) {
    appendUnitAudit(state, {
      company_id: company,
      action: "USER_CREATE",
      entity: "users",
      actor_name: auth.user.full_name,
      target_name: user.full_name,
      reason: null,
      reference: null,
      roles_before: null,
      roles_after: null,
    });
  }
  return created(serializeUser(user, hideHours));
}

// ---------- Phiên ----------
function visibleSessions(ctx: Ctx) {
  return [...ctx.state.sessions.values()]
    .filter((s) => !s.revoked && s.client !== "passenger")
    .map((s) => ({ session: s, user: ctx.state.users.find((u) => u.id === s.user_id)! }))
    .filter(({ user }) => (ctx.auth.has("ADMIN") ? isManagement(user) : isStaff(user) && user.company_id === ctx.auth.user.company_id));
}

function listSessions(ctx: Ctx) {
  const all = visibleSessions(ctx);
  const items = all.map(({ session, user }) => {
    const shift = ctx.state.assignments.find((a) => a.user_id === user.id && a.start_at.startsWith(vnDay()));
    const onDevice = session.client === "pos" || session.client === "counter";
    return {
      ...sessionInfo(user, session),
      company_name: companyRef(user.company_id)?.name ?? null,
      created_at: session.created_at,
      multi_device: all.filter((x) => x.user.id === user.id).length > 1,
      is_current: session.id === ctx.auth.sessionId,
      shift_match: onDevice && shift ? { start_at: shift.start_at, route_ref: shift.route?.ref ?? null, counter_location: shift.counter_location } : null,
    };
  });
  return page(items, ctx.query);
}

// ---------- Thiết bị ----------
const scopedDevices = (ctx: Ctx) => ctx.state.devices.filter((d) => inScope(ctx, d.company_id));
const findDevice = (ctx: Ctx): MockDevice => scopedDevices(ctx).find((d) => d.id === ctx.params.device_id) ?? notFound("Thiết bị");
const serializeDevice = ({ company_id: _company, ...d }: MockDevice): AdminDevice => d;

function listDevices(ctx: Ctx) {
  const all = scopedDevices(ctx);
  const q = ctx.query;
  const found = all.filter(
    (d) =>
      (!q.get("status") || d.status === q.get("status")) &&
      (!q.get("kind") || d.kind === q.get("kind")) &&
      (matches(q.get("q"), d.name, d.last_user_name) || matches((q.get("q") ?? "").replace(/\s/g, ""), d.pairing_code)),
  );
  const count = (kind: string) => all.filter((d) => d.kind === kind && d.status === "ACTIVE").length;
  return {
    ...page(found.map(serializeDevice), q),
    counts: { POS: count("POS"), EXIT_READER: count("EXIT_READER"), COUNTER: count("COUNTER"), PENDING: all.filter((d) => d.status === "PENDING").length },
  };
}

function approveDevices(ctx: Ctx) {
  const emergency = ctx.auth.has("MANAGER:COMPANY");
  const note = emergency ? requireReason(ctx.body.emergency_reason) : null;
  const items = Array.isArray(ctx.body.items) ? (ctx.body.items as Array<{ device_id: string; name: string }>) : [];
  return {
    results: items.map(({ device_id, name }) => {
      const d = scopedDevices(ctx).find((x) => x.id === device_id);
      const error_code = !d ? "NOT_FOUND" : d.status !== "PENDING" && (emergency || d.status !== "REJECTED") ? "DEVICE_NOT_PENDING" : null;
      if (d && !error_code) {
        Object.assign(d, { status: "ACTIVE", name, pairing_code: null, approved_in_emergency: emergency, decision_note: note });
        appendUnitAudit(ctx.state, {
          company_id: d.company_id,
          action: emergency ? "DEVICE_APPROVE_EMERGENCY" : "DEVICE_APPROVE",
          entity: "devices",
          actor_name: ctx.auth.user.full_name,
          target_name: d.name,
          reason: note,
          reference: null,
          roles_before: null,
          roles_after: null,
        });
      }
      return { device_id, ok: !error_code, error_code };
    }),
  };
}

// ---------- Phân ca ----------
const scopedAssignments = (ctx: Ctx) =>
  ctx.state.assignments.filter((a) => inScope(ctx, ctx.state.users.find((u) => u.id === a.user_id)?.company_id ?? null));

function listAssignments(ctx: Ctx) {
  const week = ctx.query.get("week_start");
  const end = week ? new Date(Date.parse(`${week}T00:00:00Z`) + 7 * 86400_000).toISOString().slice(0, 10) : "";
  return page(
    scopedAssignments(ctx).filter((a) => !week || (a.start_at.slice(0, 10) >= week && a.start_at.slice(0, 10) < end)),
    ctx.query,
  );
}

function createAssignment(ctx: Ctx) {
  const { state, body } = ctx;
  const user = visibleUsers(ctx).find((u) => u.id === body.user_id) ?? notFound("Nhân viên");
  if (user.status !== "ACTIVE") fail(409, "USER_NOT_ACTIVE", "Tài khoản không đang hoạt động.");
  const routeId = str(body.route_id);
  if (routeId && !getRouteDetail(routeId)) notFound("Tuyến");
  const start = str(body.start_at);
  const end = str(body.end_at);
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (!(startMs < endMs)) fail(422, "VALIDATION_ERROR", "Giờ ca không hợp lệ.");
  if (endMs <= now()) fail(422, "ASSIGNMENT_IN_PAST", "Không thể tạo phân ca có giờ kết thúc đã qua.");
  const activeShifts = state.assignments.filter(
    (a) => a.user_id === user.id && a.status !== "CANCELLED" && a.status !== "NEEDS_REPLACEMENT",
  );
  if (activeShifts.some((a) => Date.parse(a.start_at) < endMs && startMs < Date.parse(a.end_at))) {
    fail(409, "SHIFT_CONFLICT", "Trùng giờ với ca đã phân.");
  }
  const workDate = start.slice(0, 10);
  const warnings: string[] = [];
  const sameDayHours =
    (endMs - startMs) / 3600_000 +
    activeShifts
      .filter((a) => a.start_at.slice(0, 10) === workDate)
      .reduce((acc, a) => acc + (Date.parse(a.end_at) - Date.parse(a.start_at)) / 3600_000, 0);
  if (sameDayHours > 10) {
    warnings.push(`Vượt số giờ làm tối đa trong ngày (${sameDayHours.toFixed(1)}h > 10h).`);
  }
  const minRestMs = 10 * 3600_000;
  for (const a of activeShifts) {
    const gapBefore = startMs - Date.parse(a.end_at);
    const gapAfter = Date.parse(a.start_at) - endMs;
    if ((gapBefore >= 0 && gapBefore < minRestMs) || (gapAfter >= 0 && gapAfter < minRestMs)) {
      warnings.push("Thời gian nghỉ giữa hai ca dưới 10 giờ.");
      break;
    }
  }
  const overrideReason = str(body.override_reason);
  if (warnings.length > 0 && !overrideReason) {
    fail(422, "SOFT_CONSTRAINT_WARNING", warnings.join("; "));
  }
  const item: AdminAssignment = {
    id: nextId(state, "assign"),
    user_id: user.id,
    user_name: user.full_name ?? "",
    role: body.role === "CASHIER" ? "CASHIER" : "CREW",
    duty: (body.duty as AdminAssignment["duty"]) ?? null,
    pos_holder: Boolean(body.pos_holder),
    route: routeId ? getRouteRef(routeId) : null,
    vehicle_plate: str(body.vehicle_plate) || null,
    counter_location: str(body.counter_location) || null,
    start_at: start,
    end_at: end,
    status: "PUBLISHED",
  };
  state.assignments.push(item);
  return created(item);
}

// ---------- Đối soát ca ----------
const userName = (state: MockState, id: string) => state.users.find((u) => u.id === id)?.full_name ?? "";
const scopedShifts = (ctx: Ctx) => ctx.state.shifts.filter((s) => inScope(ctx, s.company_id));
const findShift = (ctx: Ctx): MockShift => scopedShifts(ctx).find((s) => s.id === ctx.params.shift_id) ?? notFound("Ca");

/** Ca chưa nhập tiền (OPEN, CLOSED) không mang số phải nộp hay số vé lẻ. */
function serializeShift(ctx: Ctx, s: MockShift): AdminShift {
  const base = {
    id: s.id,
    slip_code: s.slip_code,
    user_id: s.user_id,
    user_name: userName(ctx.state, s.user_id),
    role: s.role,
    duty: s.duty,
    company_id: s.company_id,
    route: getRouteRef(s.route_id),
    vehicle_plate: s.vehicle_plate,
    device_name: s.device_name,
    opened_at: s.opened_at,
  };
  if (s.status === "OPEN") return { ...base, status: "OPEN", device_last_seen_at: iso(s.device_last_seen) };
  const closed_at = s.closed_at!;
  if (s.status === "CLOSED") {
    return { ...base, status: "CLOSED", closed_at, force_closed: s.force_closed, overdue: now() - Date.parse(closed_at) > 12 * 3600_000 };
  }
  const { by, ...received } = s.received!;
  const settled: SettledShift = {
    ...base,
    status: s.status,
    closed_at,
    force_closed: s.force_closed,
    ticket_count: s.ticket_count,
    expected_cash: s.expected_cash,
    ...received,
    difference: received.received_cash - s.expected_cash,
    reprint_count: null,
    resolution: s.resolved?.resolution ?? null,
    discrepancy_reason: s.resolved?.discrepancy_reason ?? null,
    resolved_by_name: s.resolved?.resolved_by_name ?? null,
    can_resolve: s.status === "DISCREPANCY" && !s.resolved && ctx.auth.has("MANAGER:COMPANY") && ![by, s.user_id, s.force_closed_by].includes(ctx.auth.user.id),
  };
  return settled;
}

const onDate = (ctx: Ctx) => (s: MockShift) => !ctx.query.get("date") || s.opened_at.startsWith(ctx.query.get("date")!);

function listShifts(ctx: Ctx) {
  const status = ctx.query.get("status");
  const resolved = ctx.query.get("resolved");
  const found = scopedShifts(ctx)
    .filter(onDate(ctx))
    .filter((s) => s.status === status && (resolved === null || status !== "DISCREPANCY" || String(Boolean(s.resolved)) === resolved));
  return page(found.map((s) => serializeShift(ctx, s)), ctx.query);
}

function receiveCash(ctx: Ctx) {
  const s = findShift(ctx);
  if (s.status !== "CLOSED") fail(409, "SHIFT_NOT_CLOSED", "Ca không ở trạng thái chờ nộp tiền.");
  if (s.user_id === ctx.auth.user.id) fail(403, "SELF_RECEIVE_FORBIDDEN", "Không tự nhận tiền ca của mình.");
  const cash = Number(ctx.body.received_cash);
  if (!Number.isInteger(cash) || cash < 0) fail(422, "VALIDATION_ERROR", "Số tiền không hợp lệ.");
  s.received = {
    received_cash: cash,
    received_by_name: ctx.auth.user.full_name ?? "",
    received_at: iso(),
    received_note: str(ctx.body.note) || null,
    by: ctx.auth.user.id,
  };
  s.status = cash === s.expected_cash && !s.force_closed ? "RECONCILED" : "DISCREPANCY";
  return serializeShift(ctx, s);
}

function resolveShift(ctx: Ctx) {
  const s = findShift(ctx);
  if (s.status !== "DISCREPANCY") fail(409, "SHIFT_NOT_DISCREPANCY", "Ca không lệch tiền.");
  if (s.resolved) fail(409, "ALREADY_RESOLVED", "Ca đã được xử lý.");
  if ([s.received!.by, s.user_id, s.force_closed_by].includes(ctx.auth.user.id)) {
    fail(403, "SELF_RESOLVE_FORBIDDEN", "Người nộp, người nhận tiền hoặc người đóng ca cưỡng bức không tự xử lý lệch.");
  }
  const reason = requireReason(ctx.body.reason);
  s.resolved = { resolution: ctx.body.resolution as SettledShift["resolution"], discrepancy_reason: reason, resolved_by_name: ctx.auth.user.full_name };
  return serializeShift(ctx, s);
}

function forceClose(ctx: Ctx) {
  const s = findShift(ctx);
  if (s.status !== "OPEN") fail(409, "SHIFT_ALREADY_CLOSED", "Ca đã kết.");
  requireReason(ctx.body.note);
  if (now() - s.device_last_seen < 15 * 60_000 && !ctx.body.confirm_recent_contact) {
    fail(409, "DEVICE_RECENTLY_SEEN", "Máy vừa liên lạc server, xác nhận trước khi đóng ca.");
  }
  Object.assign(s, { status: "CLOSED", closed_at: iso(), force_closed: true, force_closed_by: ctx.auth.user.id });
  const device = ctx.state.devices.find((d) => d.name === s.device_name && d.company_id === s.company_id);
  if (device) device.status = "REVOKED";
  return serializeShift(ctx, s);
}

// ---------- Thẻ, chặn, nợ, nghi vấn ----------
const findCard = (ctx: Ctx) => ctx.state.cards.find((c) => c.id === ctx.params.card_id) ?? notFound("Thẻ");
const serializeCard = ({ uid: _uid, owner_user_id: _owner, owner_phone: _a, manager_phone: _b, ...card }: MockState["cards"][number]) => card;
const listCard = (c: MockState["cards"][number]) => omit(serializeCard(c), "locked_at", "lock_reason", "balance", "suspicious_scans");
const cardDetail = (state: MockState, c: MockState["cards"][number]) => ({ ...serializeCard(c), balance: walletOf(state, c.owner_user_id).balance });

function setCard(ctx: Ctx, status: "LOCKED" | "ACTIVE") {
  const card = findCard(ctx);
  requireReason(ctx.body.reason);
  Object.assign(card, {
    status,
    under_review: false,
    locked_at: status === "LOCKED" ? (card.locked_at ?? iso()) : null,
    lock_reason: status === "LOCKED" ? (card.lock_reason ?? "SUSPECTED_CLONE") : null,
  });
  return { id: card.id, status };
}

function debtAccounts(ctx: Ctx) {
  const all = ctx.state.users
    .filter((u) => u.roles.some((r) => r.role === "PASSENGER") && walletOf(ctx.state, u.id).debt > 0)
    .map((u) => {
      const wallet = walletOf(ctx.state, u.id);
      const trips = wallet.trips.filter((t) => t.status === "DEBT");
      return {
        search: u.phone,
        item: {
          user_id: u.id,
          phone_masked: maskPhone(u.phone),
          debt: wallet.debt,
          scan_count: trips.length || 1,
          routes: trips.length ? trips.map((t) => t.route) : [getRouteRef("route-008")],
          since: trips[0]?.boarded_at ?? vnAt(-1, "18:00"),
        },
      };
    });
  return {
    ...page(all.filter((a) => matches(ctx.query.get("q"), a.search)).map((a) => a.item), ctx.query),
    total_accounts: all.length,
    total_debt: all.reduce((n, a) => n + a.item.debt, 0),
  };
}

const findFlag = (ctx: Ctx) => ctx.state.reviewFlags.find((f) => f.id === ctx.params.flag_id) ?? notFound("Lượt nghi vấn");
const flagSummary = (f: MockState["reviewFlags"][number]) => omit(f, "company", "user_name", "scans", "missing_count", "shift_scan_count");

// ---------- Tổng quan, báo cáo ----------
const SAMPLE: Record<CompanyId, { paid: number; free: number; revenue: number; trips: number; offline: number; incurred: number; collected: number; accounts: number }> = {
  "comp-samco": { paid: 140, free: 9, revenue: 980000, trips: 8, offline: 3, incurred: 96000, collected: 70000, accounts: 4 },
  "comp-htx": { paid: 70, free: 5, revenue: 490000, trips: 4, offline: 2, incurred: 42000, collected: 30000, accounts: 2 },
};

interface Unit {
  key: string;
  label: string;
  route_name: string | null;
  company: CompanyId;
  /** Số tuyến của đơn vị để chia số mẫu khi gom theo tuyến. */
  share: number;
}

function units(ctx: Ctx, groupBy: string): Unit[] {
  const companies = (Object.keys(COMPANY_NAMES) as CompanyId[]).filter((id) => inScope(ctx, id));
  if (groupBy !== "route") {
    return companies.map((id) => ({ key: id, label: COMPANY_NAMES[id], route_name: null, company: id, share: 1 }));
  }
  return SEED_ROUTES.filter((r) => companies.includes(companyIdFor(r.ref))).map((r) => {
    const company = companyIdFor(r.ref);
    return {
      key: r.id,
      label: `Tuyến ${r.ref}`,
      route_name: r.name,
      company,
      share: SEED_ROUTES.filter((x) => companyIdFor(x.ref) === company).length,
    };
  });
}

/** Chia đều, phần dư cộng vào tuyến đầu để tổng theo tuyến bằng tổng theo đơn vị. */
function portion(total: number, unit: Unit, list: Unit[]): number {
  const first = list.find((u) => u.company === unit.company) === unit;
  return Math.floor(total / unit.share) + (first ? total % unit.share : 0);
}

function reportRow(ctx: Ctx, kind: ReportKind, unit: Unit, list: Unit[]): ReportRows[ReportKind] {
  const sample = SAMPLE[unit.company];
  const get = (n: number) => portion(n, unit, list);
  const rides = get(sample.paid) + get(sample.free);
  const offline_rides = get(sample.offline);
  if (kind === "revenue") {
    return { paid_rides: get(sample.paid), free_rides: get(sample.free), revenue: get(sample.revenue), trips: get(sample.trips), offline_ratio: rides ? offline_rides / rides : 0 };
  }
  if (kind === "debt") {
    return { incurred: get(sample.incurred), collected: get(sample.collected), outstanding: get(sample.incurred) - get(sample.collected), accounts: get(sample.accounts) };
  }
  if (kind === "offline") return { rides, offline_rides, offline_ratio: rides ? offline_rides / rides : 0 };
  // Chỉ tính ca đã nhập tiền, để báo cáo không lộ số phải nộp của ca đang chờ.
  const from = ctx.query.get("from")!;
  const to = ctx.query.get("to")!;
  const done = ctx.state.shifts.filter(
    (s) =>
      s.company_id === unit.company &&
      (unit.key === unit.company || s.route_id === unit.key) &&
      s.received &&
      s.opened_at.slice(0, 10) >= from &&
      s.opened_at.slice(0, 10) <= to,
  );
  const sum = (f: (s: MockShift) => number) => done.reduce((n, s) => n + f(s), 0);
  return {
    closed_shifts: done.length,
    expected_cash: sum((s) => s.expected_cash),
    received_cash: sum((s) => s.received!.received_cash),
    difference: sum((s) => s.received!.received_cash - s.expected_cash),
    discrepancy_shifts: done.filter((s) => s.status === "DISCREPANCY").length,
    forced_closures: done.filter((s) => s.force_closed).length,
  };
}

function report(ctx: Ctx) {
  const kind = ctx.params.kind as ReportKind;
  if (!["revenue", "debt", "reconciliation", "offline"].includes(kind)) fail(400, "INVALID_REPORT_KIND", `Không hỗ trợ ${kind}.`);
  const from = ctx.query.get("from");
  const to = ctx.query.get("to");
  if (!from || !to) fail(422, "VALIDATION_ERROR", "Thiếu from, to.");
  const group_by = ctx.query.get("group_by") === "route" ? "route" : "company";
  const list = units(ctx, group_by);
  const rows = list.map((u) => ({ key: u.key, label: u.label, route_name: u.route_name, ...reportRow(ctx, kind, u, list) }));
  const totals: Record<string, number> = {};
  for (const row of rows) {
    for (const [k, v] of Object.entries(row)) if (typeof v === "number") totals[k] = (totals[k] ?? 0) + v;
  }
  if ("offline_ratio" in totals) {
    const companies = [...new Set(list.map((u) => u.company))];
    const rides = companies.reduce((n, c) => n + SAMPLE[c].paid + SAMPLE[c].free, 0);
    totals.offline_ratio = rides ? companies.reduce((n, c) => n + SAMPLE[c].offline, 0) / rides : 0;
  }
  return { kind, from, to, group_by, totals, rows };
}

function dashboard(ctx: Ctx) {
  const center = ctx.auth.has("MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "ADMIN");
  const list = units(ctx, center ? "company" : "route");
  const shifts = scopedShifts(ctx);
  // Doanh thu chỉ là số mẫu, không cộng tiền mặt của ca chưa đối soát.
  const breakdown = list.map((u) => ({
    key: u.key,
    label: u.label,
    route_name: u.route_name,
    rides: portion(SAMPLE[u.company].paid + SAMPLE[u.company].free, u, list),
    revenue: portion(SAMPLE[u.company].revenue, u, list),
    offline_ratio: SAMPLE[u.company].offline / (SAMPLE[u.company].paid + SAMPLE[u.company].free),
    open_shifts: shifts.filter((s) => s.status === "OPEN" && (center ? s.company_id === u.key : s.route_id === u.key)).length,
  }));
  const total = (f: (b: (typeof breakdown)[number]) => number) => breakdown.reduce((n, b) => n + f(b), 0);
  const debt = debtAccounts(ctx);
  const companies = [...new Set(list.map((u) => u.company))];
  const rides = total((b) => b.rides);
  const totalRevenue = total((b) => b.revenue);
  const routeUnits = units(ctx, "route");
  const crowdingLevels = ["HIGH", "MEDIUM", "LOW", "MEDIUM", "UNKNOWN"] as const;
  const top_routes = center
    ? routeUnits
        .map((u, idx) => {
          const r = SEED_ROUTES.find((item) => item.id === u.key)!;
          return {
            route_id: r.id,
            ref: r.ref,
            name: r.name,
            rides: portion(SAMPLE[u.company].paid + SAMPLE[u.company].free, u, routeUnits),
            revenue: portion(SAMPLE[u.company].revenue, u, routeUnits),
            crowding: crowdingLevels[idx % crowdingLevels.length],
          };
        })
        .filter((r) => r.rides > 0)
        .sort((a, b) => b.rides - a.rides)
        .slice(0, 5)
    : null;
  const weights = [2, 5, 9, 12, 8, 6, 5, 5, 6, 7, 8, 10, 12, 9, 6, 4, 2];
  const weightSum = weights.reduce((a, b) => a + b, 0);
  let assigned = 0;
  const rides_by_hour = weights.map((w, i) => {
    const val = i === weights.length - 1 ? rides - assigned : Math.floor((rides * w) / weightSum);
    assigned += val;
    return { hour: 5 + i, rides: val };
  });
  return {
    date: vnDay(),
    as_of: iso(),
    revenue: totalRevenue,
    revenue_prev_week: Math.round(totalRevenue * 0.96),
    compare: {
      wallet_today: Math.round(totalRevenue * 0.7),
      wallet_prev_week: Math.round(totalRevenue * 0.66),
    },
    top_routes,
    rides,
    free_rides: companies.reduce((n, c) => n + SAMPLE[c].free, 0),
    offline_ratio: rides ? companies.reduce((n, c) => n + SAMPLE[c].offline, 0) / rides : 0,
    top_offline_route: getRouteRef(companies.includes("comp-htx") ? "route-019" : "route-150"),
    open_shifts: total((b) => b.open_shifts),
    discrepancy_shifts: shifts.filter((s) => s.status === "DISCREPANCY" && !s.resolved).length,
    debt: center ? { total: debt.total_debt, accounts: debt.total_accounts } : null,
    open_review_flags: center ? ctx.state.reviewFlags.filter((f) => f.status === "OPEN").length : null,
    rides_by_hour,
    breakdown,
  };
}

function hhmmVn(isoStr: string): string {
  const d = new Date(Date.parse(isoStr) + 7 * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function companyAttention(ctx: Ctx): CompanyAttention {
  const cid = ctx.auth.user.company_id;
  const uid = ctx.auth.user.id;
  const today = vnDay();
  const items: CompanyAttentionItem[] = [];

  // 1. SOS đang mở
  const openSos = listOpenMockIncidents(cid);
  for (const s of openSos) {
    items.push({
      id: `sos:${s.id}`,
      kind: "SOS",
      time_label: hhmmVn(s.pressed_at),
      title: `Báo động SOS${s.route_ref ? ` tuyến ${s.route_ref}` : ""}${s.vehicle_plate ? `, xe ${s.vehicle_plate}` : ""}`,
      action_label: "Xử lý SOS",
      action_path: "/company/sos",
      waiting_other_manager: false,
      urgent: true,
    });
  }

  // 2. Ca thiếu người hôm nay (giờ gần nhất trước)
  const missingShifts = getMockDispatchForDate(cid, today)
    .filter((d) => d.status === "NEEDS_REPLACEMENT")
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
  for (const d of missingShifts) {
    items.push({
      id: `shift:${d.id}`,
      kind: "SHIFT_NEEDS_REPLACEMENT",
      time_label: hhmmVn(d.start_at),
      title: `Ca ${d.route ? d.route.ref : d.counter_location || "quầy"}${d.vehicle_plate ? `, xe ${d.vehicle_plate}` : ""} thiếu người`,
      action_label: "Chọn người thay",
      action_path: `/company/dispatch?date=${today}&shift=${d.id}`,
      waiting_other_manager: false,
      urgent: true,
    });
  }

  // 3. Máy chờ duyệt khẩn cấp
  const pendingDevs = ctx.state.devices.filter((d) => d.company_id === cid && d.status === "PENDING");
  for (const dev of pendingDevs) {
    items.push({
      id: `dev:${dev.id}`,
      kind: "PENDING_DEVICE",
      time_label: hhmmVn(dev.enrolled_at),
      title: `Máy ${dev.pairing_code ?? dev.kind} chờ duyệt khẩn cấp`,
      action_label: "Duyệt máy",
      action_path: `/company/devices/${dev.id}/approve`,
      waiting_other_manager: false,
      urgent: false,
    });
  }

  // 4. Tiền ca quá hạn nộp (>12h)
  const companyShifts = ctx.state.shifts.filter((s) => s.company_id === cid);
  const overdueClosed = companyShifts.filter(
    (s) => s.status === "CLOSED" && s.closed_at && now() - Date.parse(s.closed_at) > 12 * 3600_000,
  );
  for (const s of overdueClosed) {
    const hrs = Math.max(1, Math.floor((now() - Date.parse(s.closed_at!)) / 3600_000) - 12);
    const uname = userName(ctx.state, s.user_id) || "Nhân viên";
    items.push({
      id: `cash:${s.id}`,
      kind: "OVERDUE_CASH",
      time_label: `Quá hạn ${hrs} giờ`,
      title: `${uname} chưa nộp tiền ca`,
      action_label: "Nhận tiền",
      action_path: `/company/shifts/${s.id}/receive-cash`,
      waiting_other_manager: s.user_id === uid,
      urgent: true,
    });
  }

  // 5. Ca lệch tiền chưa xử lý
  const openDiscrepancies = companyShifts.filter((s) => s.status === "DISCREPANCY" && !s.resolved);
  for (const s of openDiscrepancies) {
    const uname = userName(ctx.state, s.user_id) || "Nhân viên";
    const blocked = [s.received?.by, s.user_id, s.force_closed_by].includes(uid);
    items.push({
      id: `disc:${s.id}`,
      kind: "DISCREPANCY_SHIFT",
      time_label: s.received?.received_at ? hhmmVn(s.received.received_at) : "Lệch tiền",
      title: `Ca ${s.slip_code} của ${uname} lệch tiền chưa xử lý`,
      action_label: blocked ? null : "Xử lý lệch",
      action_path: blocked ? null : "/company/shifts",
      waiting_other_manager: blocked,
      urgent: false,
    });
  }

  // 6. Đơn xin nghỉ chờ duyệt (đơn gấp lên trước)
  const pendingAbsences = getMockPendingAbsences(cid).sort((a, b) => Number(b.urgent) - Number(a.urgent));
  for (const a of pendingAbsences) {
    items.push({
      id: `abs:${a.id}`,
      kind: "PENDING_ABSENCE",
      time_label: a.urgent ? "Đơn gấp" : "Đơn nghỉ",
      title: `${a.urgent ? "Đơn nghỉ gấp" : "Đơn xin nghỉ"} của ${a.user_name ?? "nhân viên"}`,
      action_label: "Xem đơn",
      action_path: "/company/absences",
      waiting_other_manager: false,
      urgent: a.urgent,
    });
  }

  // 7. Khoản lương riêng chờ duyệt
  const pendingAdj = getMockPendingPayAdjustments(cid);
  for (const adj of pendingAdj) {
    const selfCreated = adj.created_by === uid;
    items.push({
      id: `pay:${adj.id}`,
      kind: "PENDING_PAY_ADJUSTMENT",
      time_label: `${adj.month.slice(5)}/${adj.month.slice(0, 4)}`,
      title: `Khoản lương chờ duyệt cho ${adj.user_name}`,
      action_label: selfCreated ? null : "Xem bảng lương",
      action_path: selfCreated ? null : "/company/payroll",
      waiting_other_manager: selfCreated,
      urgent: false,
    });
  }

  // 8. Đổi số điện thoại chờ xác nhận
  const pendingPhones = ctx.state.users.filter(
    (u) => u.company_id === cid && isStaff(u) && Boolean(u.pending_phone),
  );
  for (const u of pendingPhones) {
    const selfRequested = u.pending_phone?.by_id === uid;
    items.push({
      id: `phone:${u.id}`,
      kind: "PENDING_PHONE_CHANGE",
      time_label: u.pending_phone?.at ? hhmmVn(u.pending_phone.at) : "Đổi số",
      title: `Xác nhận đổi số cho ${u.full_name ?? u.username ?? "nhân viên"}`,
      action_label: selfRequested ? null : "Xác nhận",
      action_path: selfRequested ? null : `/company/staff/${u.id}`,
      waiting_other_manager: selfRequested,
      urgent: false,
    });
  }

  // 9. Phản ánh khách chưa trả lời
  const openFeedback = listOpenMockFeedback(cid);
  for (const fb of openFeedback) {
    items.push({
      id: `fb:${fb.id}`,
      kind: "OPEN_FEEDBACK",
      time_label: hhmmVn(fb.occurred_at),
      title: `Phản ánh #${fb.number} (tuyến ${fb.route.ref}) chưa trả lời`,
      action_label: "Trả lời",
      action_path: "/company/feedback",
      waiting_other_manager: false,
      urgent: false,
    });
  }

  return {
    as_of: iso(),
    counts: {
      sos: openSos.length,
      dispatch: missingShifts.length + pendingAbsences.length,
      cash: openDiscrepancies.length + overdueClosed.length,
      payroll: pendingAdj.filter((a) => a.created_by !== uid).length,
      staff: pendingPhones.filter((u) => u.pending_phone?.by_id !== uid).length,
    },
    items,
  };
}

function dashboardAttention(ctx: Ctx) {
  const uid = ctx.auth.user.id;
  const today = vnDay();
  const pending_users = ctx.state.users.filter(
    (u) => u.status === "PENDING" && isManagement(u) && u.created_by !== uid,
  ).length;
  const pending_phone_changes = ctx.state.users.filter((u) => {
    if (!u.pending_phone || u.status === "PENDING" || !isManagement(u)) return false;
    const byId = u.pending_phone.by_id;
    if (!byId || byId === uid) return false;
    const proposer = ctx.state.users.find((x) => x.id === byId);
    return Boolean(proposer && proposer.roles.some((r) => r.role === "ADMIN"));
  }).length;
  return {
    as_of: iso(),
    open_sos: countOpenMockIncidents(),
    change_requests: summarizeMockPendingChanges(uid, today),
    pending_users,
    pending_phone_changes,
    discrepancy_shifts: ctx.state.shifts.filter((s) => s.status === "DISCREPANCY" && !s.resolved).length,
    open_review_flags: ctx.state.reviewFlags.filter((f) => f.status === "OPEN").length,
  };
}

/** Admin chỉ đổi số của Quản lý, IT, Admin khác; IT và Quản lý đơn vị chỉ của nhân viên. */
function phoneChangeGuard(ctx: Parameters<Endpoint["handle"]>[0], user: ReturnType<typeof findUser>, answering = false): void {
  const privileged = user.roles.some((r) => r.role === "MANAGER" || r.role === "IT" || r.role === "ADMIN");
  if (!ctx.auth.roles.some((r) => r.role === "ADMIN")) {
    if (privileged) notFound("Tài khoản");
    return;
  }
  if (user.id === ctx.auth.user.id && !(answering && user.roles.some((r) => r.role === "ADMIN")))
    fail(403, "SELF_ACTION_FORBIDDEN", "Không tự đổi số của mình.");
  if (!privileged) notFound("Tài khoản");
}

const get = (pattern: string, roles: string[], handle: Endpoint["handle"]): Endpoint => ({ method: "GET", pattern: `/api/v1/admin${pattern}`, roles, handle });
const post = (pattern: string, roles: string[], handle: Endpoint["handle"]): Endpoint => ({ method: "POST", pattern: `/api/v1/admin${pattern}`, roles, handle });

export const adminEndpoints: Endpoint[] = [
  get("/me", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT"], ({ state, auth }) => ({
    session: sessionInfo(auth.user, state.sessions.get(auth.sessionId)!, auth.roles),
    company: companyRef(auth.user.company_id),
    staff_count: auth.user.company_id ? state.users.filter((u) => isStaff(u) && u.company_id === auth.user.company_id).length : null,
  })),
  get("/companies", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT"], ({ state, auth }) => ({
    items: (Object.keys(COMPANY_NAMES) as CompanyId[]).map((id) => {
      const meta = getMockCompanyMeta(id);
      return {
        id,
        name: COMPANY_NAMES[id],
        status: meta.status,
        business_code: meta.business_code,
        active_routes_count: meta.active_routes_count,
        vehicle_count: meta.vehicle_count,
        status_reason: meta.status_reason,
        manager_count: auth.has("ADMIN")
          ? state.users.filter((u) => u.company_id === id && u.status === "ACTIVE" && u.roles.some((r) => r.role === "MANAGER")).length
          : null,
      };
    }),
  })),
  post("/auth/report-wrong-company", UNIT_ROLES, ({ state, auth, body }) => {
    if (!COMPANY_NAMES[str(body.claimed_company_id) as CompanyId]) notFound("Đơn vị");
    state.sessions.get(auth.sessionId)!.revoked = true;
    return { status: "ok" };
  }),
  get("/users", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT"], (ctx) => {
    const status = ctx.query.get("status");
    const hideHours = isItOnly(ctx);
    const found = visibleUsers(ctx).filter(
      (u) => (!status || u.status === status) && matches(ctx.query.get("q"), u.full_name, u.username, u.phone),
    );
    return page(found.map((u) => serializeUser(u, hideHours)), ctx.query);
  }),
  get("/users/{user_id}", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT"], (ctx) =>
    serializeUser(findUser(ctx), isItOnly(ctx)),
  ),
  post("/users", ["ADMIN", "IT"], createUser),
  { method: "PATCH", pattern: "/api/v1/admin/users/{user_id}", roles: ["ADMIN", "IT"], handle: (ctx) => {
    const user = findUser(ctx);
    const rolesBefore = user.roles.filter((r) => r.role !== "PASSENGER").map((r) => r.role);
    if (typeof ctx.body.full_name === "string") user.full_name = ctx.body.full_name;
    if (Array.isArray(ctx.body.roles)) {
      const roles = ctx.body.roles as RoleGrant[];
      if (user.id === ctx.auth.user.id) fail(403, "SELF_ACTION_FORBIDDEN", "Không tự đổi vai trò của mình.");
      const allowed = ctx.auth.has("IT") ? ["CREW", "CASHIER"] : ["MANAGER", "IT", "ADMIN"];
      if (!roles.length || !roles.every((r) => allowed.includes(r.role))) {
        fail(403, ctx.auth.has("IT") ? "IT_ROLE_LIMIT" : "ADMIN_ROLE_LIMIT", "Vai trò ngoài quyền được gán.");
      }
      const newKeys = new Set(roles.map((r) => `${r.role}:${r.scope ?? ""}`));
      const removedRoles = user.roles
        .filter((r) => r.role !== "PASSENGER" && !newKeys.has(`${r.role}:${r.scope ?? ""}`))
        .map((r) => r.role);
      const removedStaff = removedRoles.filter((r) => r === "CREW" || r === "CASHIER");
      if (
        removedStaff.length &&
        ctx.state.shifts.some((s) => s.user_id === user.id && s.status === "OPEN" && removedStaff.includes(s.role))
      ) {
        fail(409, "ROLE_IN_OPEN_SHIFT", "Nhân viên đang mở ca với vai trò bị bỏ. Kết ca trước rồi mới đổi vai trò.");
      }
      user.roles = [...user.roles.filter((r) => r.role === "PASSENGER"), ...roles];
      if (removedStaff.length) revokeSessions(ctx.state, user.id);
    }
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_UPDATE",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason: null,
        reference: null,
        roles_before: rolesBefore,
        roles_after: user.roles.filter((r) => r.role !== "PASSENGER").map((r) => r.role),
      });
    }
    return serializeUser(user, isItOnly(ctx));
  } },
  post("/users/{user_id}/confirm", ["ADMIN"], (ctx) => {
    const user = findUser(ctx);
    if (user.status !== "PENDING") fail(409, "USER_NOT_PENDING", "Tài khoản không chờ xác nhận.");
    if (user.created_by === ctx.auth.user.id) fail(403, "SELF_APPROVAL_FORBIDDEN", "Người xác nhận phải khác người tạo.");
    user.status = "ACTIVE";
    return serializeUser(user);
  }),
  post("/users/{user_id}/lock", ["ADMIN", "IT", "MANAGER:COMPANY"], (ctx) => {
    if (ctx.params.user_id === ctx.auth.user.id) fail(403, "SELF_ACTION_FORBIDDEN", "Không tự khóa tài khoản của mình.");
    const user = findUser(ctx);
    const reason = requireReason(ctx.body.reason);
    if (user.status !== "ACTIVE") fail(409, "USER_NOT_ACTIVE", "Chỉ khóa được tài khoản đang hoạt động.");
    const admins = ctx.state.users.filter((u) => u.status === "ACTIVE" && u.roles.some((r) => r.role === "ADMIN")).length;
    if (user.roles.some((r) => r.role === "ADMIN") && admins <= 2) fail(409, "MIN_ACTIVE_ADMINS", "Phải còn ít nhất 2 Admin đang hoạt động.");
    user.status = "LOCKED";
    revokeSessions(ctx.state, user.id);
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_LOCK",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return serializeUser(user, isItOnly(ctx));
  }),
  post("/users/{user_id}/unlock", ["ADMIN", "IT"], (ctx) => {
    const user = findUser(ctx);
    const reason = requireReason(ctx.body.reason);
    if (user.status !== "LOCKED") fail(409, "USER_NOT_LOCKED", "Tài khoản không bị khóa.");
    user.status = "ACTIVE";
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_UNLOCK",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return serializeUser(user, isItOnly(ctx));
  }),
  get("/users/{user_id}/login-history", UNIT_ROLES, (ctx) => {
    const user = findUser(ctx);
    const items = [...ctx.state.sessions.values()]
      .filter((s) => s.user_id === user.id && s.client !== "passenger")
      .map((s) => ({ at: s.created_at, last_seen_at: s.created_at, client: s.client, device_label: s.device_label, active: !s.revoked }));
    return { items, next_cursor: null };
  }),
  post("/users/{user_id}/password-reset-link", ["ADMIN", "IT"], (ctx) => {
    const user = findUser(ctx);
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_PASSWORD_RESET_LINK",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason: null,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return { status: "ok" };
  }),
  post("/users/{user_id}/phone-change", ["IT", "ADMIN"], (ctx) => {
    const user = findUser(ctx);
    phoneChangeGuard(ctx, user);
    const reason = requireReason(ctx.body.reason);
    const phone = requireValidPhone(ctx.body.new_phone);
    if (user.pending_phone && !ctx.body.replace_pending) {
      fail(409, "PHONE_CHANGE_EXISTS", "Tài khoản đang có đề nghị đổi số chờ xác nhận.");
    }
    if (ctx.state.users.some((u) => u.phone === phone)) fail(409, "PHONE_EXISTS", "Số điện thoại đã được đăng ký.");
    user.pending_phone = { phone, by: ctx.auth.user.full_name ?? "", by_id: ctx.auth.user.id, at: iso() };
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_PHONE_CHANGE_REQUEST",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return serializeUser(user, isItOnly(ctx));
  }),
  post("/users/{user_id}/confirm-phone-change", ["MANAGER:COMPANY", "ADMIN"], (ctx) => {
    const user = findUser(ctx);
    phoneChangeGuard(ctx, user, true);
    if (user.pending_phone?.by_id === ctx.auth.user.id) fail(403, "SELF_APPROVAL_FORBIDDEN", "Người xác nhận phải khác người đề nghị.");
    if (!user.pending_phone) fail(400, "NO_PENDING_PHONE", "Không có số chờ xác nhận.");
    user.phone = user.pending_phone.phone;
    user.pending_phone = null;
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_PHONE_CHANGE_CONFIRM",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason: null,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return serializeUser(user);
  }),
  post("/users/{user_id}/reject-phone-change", ["MANAGER:COMPANY", "ADMIN"], (ctx) => {
    const user = findUser(ctx);
    phoneChangeGuard(ctx, user, true);
    if (!user.pending_phone) fail(400, "NO_PENDING_PHONE", "Không có số chờ xác nhận.");
    user.pending_phone = null;
    if (user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: user.company_id,
        action: "USER_PHONE_CHANGE_REJECT",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason: str(ctx.body.reason) || null,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return serializeUser(user);
  }),
  get("/users/{user_id}/offboard-check", UNIT_ROLES, (ctx) => offboardCheck(ctx.state, findUser(ctx))),
  post("/users/{user_id}/offboard", ["IT"], (ctx) => {
    const user = findUser(ctx);
    const reason = requireReason(ctx.body.reason);
    if (!offboardCheck(ctx.state, user).can_offboard) fail(409, "OFFBOARD_BLOCKED", "Còn ca hoặc phiên trên máy chưa xong.");
    const oldCompany = user.company_id;
    revokeSessions(ctx.state, user.id);
    user.company_id = null;
    user.roles = user.roles.filter((r) => r.role === "PASSENGER");
    for (const a of ctx.state.assignments) if (a.user_id === user.id && a.status === "PUBLISHED") a.status = "CANCELLED";
    if (oldCompany) {
      appendUnitAudit(ctx.state, {
        company_id: oldCompany,
        action: "USER_OFFBOARD",
        entity: "users",
        actor_name: ctx.auth.user.full_name,
        target_name: user.full_name,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return serializeUser(user, isItOnly(ctx));
  }),
  get("/sessions", ["ADMIN", "IT"], listSessions),
  post("/sessions/{session_id}/revoke", ["ADMIN", "IT"], (ctx) => {
    const found = visibleSessions(ctx).find((x) => x.session.id === ctx.params.session_id) ?? notFound("Phiên");
    const reason = requireReason(ctx.body.reason);
    found.session.revoked = true;
    if (found.user.company_id) {
      appendUnitAudit(ctx.state, {
        company_id: found.user.company_id,
        action: "SESSION_REVOKE_REMOTE",
        entity: "sessions",
        actor_name: ctx.auth.user.full_name,
        target_name: found.user.full_name,
        reason,
        reference: null,
        roles_before: null,
        roles_after: null,
      });
    }
    return { status: "revoked", session_id: found.session.id };
  }),
  get("/devices", ["IT", ...MANAGERS], listDevices),
  post("/devices/approve", UNIT_ROLES, approveDevices),
  post("/devices/{device_id}/reject", UNIT_ROLES, (ctx) => {
    const d = findDevice(ctx);
    const reason = requireReason(ctx.body.reason);
    if (d.status !== "PENDING") fail(409, "DEVICE_NOT_PENDING", "Máy không chờ duyệt.");
    Object.assign(d, { status: "REJECTED", decision_note: reason });
    appendUnitAudit(ctx.state, {
      company_id: d.company_id,
      action: "DEVICE_REJECT",
      entity: "devices",
      actor_name: ctx.auth.user.full_name,
      target_name: d.name ?? d.pairing_code,
      reason,
      reference: null,
      roles_before: null,
      roles_after: null,
    });
    return serializeDevice(d);
  }),
  post("/devices/{device_id}/revoke", UNIT_ROLES, (ctx) => {
    const d = findDevice(ctx);
    const reason = requireReason(ctx.body.reason);
    if (d.status === "REVOKED") fail(409, "DEVICE_ALREADY_REVOKED", "Máy đã thu hồi.");
    Object.assign(d, { status: "REVOKED", decision_note: reason });
    appendUnitAudit(ctx.state, {
      company_id: d.company_id,
      action: "DEVICE_REVOKE",
      entity: "devices",
      actor_name: ctx.auth.user.full_name,
      target_name: d.name ?? d.pairing_code,
      reason,
      reference: null,
      roles_before: null,
      roles_after: null,
    });
    return serializeDevice(d);
  }),
  get("/assignments", ["MANAGER:COMPANY", "MANAGER:CENTER_OPS"], listAssignments),
  post("/assignments", COMPANY, createAssignment),
  post("/assignments/{assignment_id}/cancel", COMPANY, (ctx) => {
    const a = scopedAssignments(ctx).find((x) => x.id === ctx.params.assignment_id) ?? notFound("Ca phân");
    if (!["DRAFT", "PUBLISHED", "NEEDS_REPLACEMENT"].includes(a.status)) fail(409, "ASSIGNMENT_NOT_CANCELLABLE", "Ca đã mở hoặc đã xong.");
    a.status = "CANCELLED";
    return a;
  }),
  get("/shifts/counts", ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"], (ctx) => {
    const shifts = scopedShifts(ctx).filter(onDate(ctx));
    const count = (status: MockShift["status"]) => shifts.filter((s) => s.status === status).length;
    return {
      open: count("OPEN"),
      awaiting_cash: count("CLOSED"),
      discrepancy: shifts.filter((s) => s.status === "DISCREPANCY" && !s.resolved).length,
      reconciled: count("RECONCILED"),
    };
  }),
  get("/shifts", ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"], listShifts),
  post("/shifts/{shift_id}/receive-cash", COMPANY, receiveCash),
  post("/shifts/{shift_id}/resolve", COMPANY, resolveShift),
  post("/shifts/{shift_id}/force-close", COMPANY, forceClose),
  get("/blocked-items", ["MANAGER:CENTER_CARE"], (ctx) =>
    page(blockedItems(ctx.state).filter((b) => matches(ctx.query.get("q"), b.search)).map(({ search: _s, ...b }) => b), ctx.query),
  ),
  get("/debt-accounts", ["MANAGER:CENTER_CARE"], debtAccounts),
  get("/cards", ["MANAGER:CENTER_CARE"], (ctx) => {
    const status = ctx.query.get("status");
    const found = ctx.state.cards.filter(
      (c) => (!status || c.status === status) && matches(ctx.query.get("q"), c.uid_suffix, c.owner_phone, c.manager_phone),
    );
    return page(found.map(listCard), ctx.query);
  }),
  get("/cards/{card_id}", ["MANAGER:CENTER_CARE"], (ctx) => cardDetail(ctx.state, findCard(ctx))),
  post("/cards/{card_id}/lock", ["MANAGER:CENTER_CARE"], (ctx) => setCard(ctx, "LOCKED")),
  post("/cards/{card_id}/unlock", ["MANAGER:CENTER_CARE"], (ctx) => setCard(ctx, "ACTIVE")),
  get("/review-flags", ["MANAGER:CENTER_CARE"], (ctx) => {
    const status = ctx.query.get("status");
    return page(ctx.state.reviewFlags.filter((f) => !status || f.status === status).map(flagSummary), ctx.query);
  }),
  get("/review-flags/{flag_id}", ["MANAGER:CENTER_CARE"], findFlag),
  post("/review-flags/{flag_id}/resolve", ["MANAGER:CENTER_CARE"], (ctx) => {
    const flag = findFlag(ctx);
    if (flag.status !== "OPEN") fail(409, "ALREADY_RESOLVED", "Lượt nghi vấn đã xử lý.");
    flag.conclusion = requireReason(ctx.body.conclusion);
    flag.status = ctx.body.status === "DISMISSED" ? "DISMISSED" : "CONFIRMED";
    return flagSummary(flag);
  }),
  get("/dashboard/attention", ["ADMIN"], dashboardAttention),
  get("/dashboard/company-attention", COMPANY, companyAttention),
  get("/dashboard", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"], dashboard),
  get("/reports/{kind}", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"], report),
  get("/reports/{kind}/export", ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"], (ctx) => {
    report(ctx);
    // Nội dung giả, chỉ đúng content-type.
    return new Reply(`PK mock ${ctx.params.kind}`, 200, XLSX);
  }),
];
