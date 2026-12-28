import assert from "node:assert/strict";
import test from "node:test";
import type { AdminMe } from "@ticketbus/api-client";
import { createAdminApi, type TokenStore } from "../src/features/auth/api";
import { derivePrimaryRole, deviceStatusMeta, getRoleMeta, type CenterScope, type PrimaryRole } from "../src/features/auth/roles";
import { canAccessPath, resolveRoute } from "../src/features/auth/routing";
import { formatClockOffset, isClockSkewWarning } from "../src/features/devices/devices";
import { INITIAL_SESSION, sessionReducer } from "../src/features/auth/session";
import { createSingleFlight } from "../src/features/auth/singleFlight";
import { errorText, friendlyErrorMessage, softConstraintDetail } from "../src/features/errors";
import {
  computeBarGeometry,
  computeNowLinePct,
  computeTimelineWindow,
  groupTimelineRows,
} from "../src/features/schedule/timeline";
import {
  addDaysIso,
  datesBetween,
  daysUntil,
  duplicateRouteRefs,
  ensureMaskedPhone,
  formatCountdown,
  formatDurationMinutes,
  formatDurationSeconds,
  formatPairing,
  formatRecent,
  formatRouteLabel,
  getMondayOfWeek,
  formatBigMoney,
  formatWaited,
  formatWeekdayDate,
  isUuid,
  parseMoneyInput,
  shortRef,
} from "../src/features/format";
import {
  createPagedList,
  debounce,
  fetchAllPages,
  findInPages,
  type ListState,
} from "../src/features/list/pagedList";
import { viewResource } from "../src/features/list/resourceState";
import {
  blockedItemLabel,
  diffHeadline,
  fillHours,
  mergeMissing,
  reportHeading,
  reviewFlagLabel,
  unresolvedFirst,
} from "../src/features/views";
import { groupShiftsByDay, toggleDayShifts } from "../src/features/bankDeposits";
import { paginate } from "../src/components/Pagination";
import { assignmentsOn, buildAssignment, cellText, partnerOf } from "../src/features/schedule/week";
import { toCsv } from "../src/features/csv";
import { companyConditions, canReceiveRoute, transferError } from "../src/features/companies";
import {
  buildCreateRequest,
  buildReason,
  choiceFromRoles,
  describeStaffRoleChange,
  MANAGER_ROLE_OPTIONS,
  managerRole,
  staffGrants,
} from "../src/features/staff/forms";
import { isValidVnPhone, normalizePhone, phoneValidationError } from "../src/features/phone";
import { canResolveTicket, ticketActionHint } from "../src/features/support/helpers";
import { clearFlash, peekFlash, setFlash } from "../src/features/flash";
import { staffPermissions } from "../src/features/staff/permissions";
import { buildRouteAfter, reenabledMethods, routeFieldLabel, routeFieldText } from "../src/features/routes/routeChange";
import {
  approveButtonLabel,
  buildComparisonRows,
  canApproveChangeRequest,
  confirmApproveDescription,
  isOverdueChangeRequest,
  summarizeChangeTitle,
} from "../src/features/changeRequests";
import {
  allowedReportTabs,
  buildReportSearch,
  CROWDING_META,
  parseReportQuery,
  resolveReportQuery,
  walletComparePercent,
} from "../src/features/adminDashboard";
import { auditDiffRows, auditSummary } from "../src/features/auditDiff";
import { auditActionLabel, auditEntityLabel } from "../src/features/auditLabels";
import type { ChangeRequestItem } from "@ticketbus/api-client";

const ROLES: PrimaryRole[] = ["ADMIN", "MANAGER_CENTER", "MANAGER_COMPANY", "IT"];

test("ma trận vai trò × đường dẫn, gồm tiền tố giả", () => {
  const areas: Record<string, PrimaryRole> = {
    "/admin": "ADMIN",
    "/center": "MANAGER_CENTER",
    "/company": "MANAGER_COMPANY",
    "/it": "IT",
  };
  for (const [area, owner] of Object.entries(areas)) {
    for (const role of ROLES) {
      for (const path of [area, `${area}/x`, `${area}/x/y`])
        assert.equal(canAccessPath(role, path), role === owner, `${role} ${path}`);
    }
  }
  for (const fake of [
    "/administrator",
    "/admin-x",
    "/items",
    "/iti/staff",
    "/centers",
    "/companyx/staff",
  ]) {
    for (const role of ROLES) assert.equal(canAccessPath(role, fake), false, `${role} ${fake}`);
  }
});

test("định tuyến: chuyển hướng, cấm, không tìm thấy, tham số", () => {
  const go = (role: PrimaryRole, path: string) =>
    resolveRoute(role, path, getRoleMeta(role, null).defaultPath);
  for (const role of ROLES) {
    const home = getRoleMeta(role, null).defaultPath;
    for (const p of ["/", "/login"]) assert.deepEqual(go(role, p), { kind: "redirect", to: home });
    assert.equal(go(role, home).kind, "page", `${role} trang chính`);
    for (const item of getRoleMeta(role, null).navItems)
      assert.equal(go(role, item.path).kind, "page", item.path);
  }
  assert.equal(go("IT", "/admin/users").kind, "forbidden");
  assert.equal(go("ADMIN", "/it/staff").kind, "forbidden");
  assert.equal(go("IT", "/items").kind, "not-found");
  assert.equal(go("ADMIN", "/administrator").kind, "not-found");
  // Đường dẫn lạ trong khu của mình không được rơi về danh sách.
  assert.equal(go("ADMIN", "/admin/khong-co").kind, "not-found");
  assert.equal(go("IT", "/it/staff/a/b/c").kind, "not-found");
  assert.equal(go("MANAGER_COMPANY", "/company/bao-cao").kind, "not-found");
  assert.equal(go("MANAGER_CENTER", "/center/staff/u1").kind, "not-found");
  assert.deepEqual(go("IT", "/it/staff/new"), { kind: "page", page: "it-staff-form", id: null });
  assert.deepEqual(go("IT", "/it/staff/u1/offboard"), {
    kind: "page",
    page: "it-offboard",
    id: "u1",
  });
  assert.deepEqual(go("IT", "/it/devices/pending"), {
    kind: "page",
    page: "it-devices-pending",
    id: null,
  });
  assert.deepEqual(go("MANAGER_COMPANY", "/company/staff/u%201/lock"), {
    kind: "page",
    page: "company-staff-lock",
    id: "u 1",
  });
});

test("chọn vai trò chính theo quyền của phiên", () => {
  assert.equal(derivePrimaryRole([{ role: "IT", scope: null }]), "IT");
  assert.equal(derivePrimaryRole([{ role: "MANAGER", scope: "CENTER_CARE" }]), "MANAGER_CENTER");
  assert.equal(derivePrimaryRole([{ role: "MANAGER", scope: "COMPANY" }]), "MANAGER_COMPANY");
  assert.equal(derivePrimaryRole([{ role: "CREW", scope: null }]), null);
  for (const opt of MANAGER_ROLE_OPTIONS) assert.equal(choiceFromRoles(opt.grants), opt.key);
  assert.equal(managerRole("CENTER_OPS").needsCompany, false);
  assert.equal(managerRole("IT").needsCompany, true);
  assert.deepEqual(
    staffGrants(true, true).map((r) => r.role),
    ["CREW", "CASHIER"],
  );
  assert.deepEqual(staffGrants(false, false), []);
  assert.deepEqual(
    staffPermissions(true, false).map((s) => s.kind),
    ["allow", "deny"],
  );
  assert.equal(staffPermissions(true, true).length, 3);
});

test("yêu cầu tạo tài khoản không mang mật khẩu; lý do khác phải ghi rõ", () => {
  const req = buildCreateRequest({
    fullName: " A ",
    phone: " 09 ",
    roles: staffGrants(true, false),
  });
  assert.deepEqual(req, { full_name: "A", phone: "09", roles: [{ role: "CREW", scope: null }] });
  assert.equal(buildReason("Lý do khác", "  "), null);
  assert.equal(buildReason("Lý do khác", "x"), "x");
  assert.equal(buildReason("Mất máy", ""), "Mất máy");
});

test("trạng thái phiên: đăng nhập, xác nhận, hết phiên, đăng xuất", () => {
  const me = {
    company: { id: "c", name: "Đơn vị A" },
    session: { full_name: "Đỗ Văn P" },
  } as AdminMe;
  let s = sessionReducer(INITIAL_SESSION, { type: "confirm" });
  assert.equal(s.confirmed, false, "chưa đăng nhập thì không xác nhận được");
  s = sessionReducer(s, { type: "attempt", username: "ql.samco1" });
  s = sessionReducer(s, { type: "signed-in", me, time: "08:05" });
  assert.equal(s.confirmed, false);
  s = sessionReducer(s, { type: "confirm" });
  assert.equal(s.confirmed, true);
  s = sessionReducer(s, { type: "expired" });
  assert.deepEqual(
    [s.me, s.confirmed, s.expired, s.lastUsername],
    [null, false, true, "ql.samco1"],
  );
  assert.equal(s.lastHint, "Đơn vị A, Đỗ Văn P, vào lúc 08:05");
  assert.equal(sessionReducer(s, { type: "expired" }).lastHint, s.lastHint);
  assert.deepEqual(sessionReducer(s, { type: "signed-out" }), INITIAL_SESSION);
});

test("bấm đúp chỉ chạy một lần, lỗi xong vẫn bấm lại được", async () => {
  const busy: boolean[] = [];
  const run = createSingleFlight((b) => busy.push(b));
  let calls = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const first = run(async () => {
    calls += 1;
    await gate;
  });
  await run(async () => {
    calls += 1;
  });
  release();
  await first;
  assert.equal(calls, 1);
  await assert.rejects(run(async () => Promise.reject(new Error("x"))));
  await run(async () => {
    calls += 1;
  });
  assert.equal(calls, 2);
  assert.equal(busy.at(-1), false);
});

type P = { items: number[]; next_cursor: string | null };
const later = () => {
  let resolve!: (v: P) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<P>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

test("danh sách: kết quả cũ về muộn không đè kết quả mới", async () => {
  let state!: ListState<number, P>;
  const list = createPagedList<number, P>((s) => (state = s));
  const slow = later();
  const fast = later();
  const a = list.reload(() => slow.promise);
  const b = list.reload(() => fast.promise);
  fast.resolve({ items: [2], next_cursor: null });
  await b;
  slow.resolve({ items: [1], next_cursor: "9" });
  await a;
  assert.deepEqual([state.items, state.nextCursor, state.loading], [[2], null, false]);
});

test("danh sách: tải thêm theo next_cursor, lỗi thì giữ phần đã có", async () => {
  let state!: ListState<number, P>;
  const list = createPagedList<number, P>((s) => (state = s));
  let fail = true;
  const seen: Array<string | undefined> = [];
  await list.reload(async (cursor) => {
    seen.push(cursor);
    if (!cursor) return { items: [1, 2], next_cursor: "2" };
    if (fail) throw new Error("mất mạng");
    return { items: [3], next_cursor: null };
  });
  await list.loadMore();
  assert.deepEqual(state.items, [1, 2]);
  assert.ok(state.error);
  fail = false;
  await list.loadMore();
  assert.deepEqual([state.items, state.nextCursor, state.error], [[1, 2, 3], null, null]);
  await list.loadMore();
  assert.deepEqual(seen, [undefined, "2", "2"]);
});

test("gõ tìm kiếm được trì hoãn, gõ tiếp thì hủy lần trước", async () => {
  const fired: string[] = [];
  debounce(() => fired.push("a"), 20)();
  debounce(() => fired.push("b"), 20);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(fired, ["b"]);
});

test("ngày tuần, đếm ngược và định dạng", () => {
  assert.equal(getMondayOfWeek(0, new Date(2026, 11, 22)), "2026-12-21");
  assert.equal(
    getMondayOfWeek(0, new Date(2026, 11, 27)),
    "2026-12-21",
    "chủ nhật thuộc tuần trước đó",
  );
  assert.equal(getMondayOfWeek(1, new Date(2026, 11, 28)), "2027-01-04");
  assert.equal(addDaysIso("2026-12-28", 6), "2027-01-03");
  assert.equal(formatCountdown(60), "1:00");
  assert.equal(formatCountdown(42), "0:42");
  assert.equal(formatPairing("A7K92M"), "A7K 92M");
  assert.equal(ensureMaskedPhone("0900000104"), "*******104");
  assert.equal(ensureMaskedPhone("*******104"), "*******104");
  const now = new Date("2026-12-22T12:00:00+07:00");
  assert.equal(formatRecent("2026-12-22T08:10:00+07:00", now), "Hôm nay 08:10");
  assert.equal(formatRecent("2026-12-21T17:45:00+07:00", now), "Hôm qua 17:45");
  assert.equal(formatRecent(null, now), "Chưa đăng nhập");
});

test("phân ca: giờ theo khung, ca đã hủy không hiện", () => {
  const body = buildAssignment({
    userId: "u",
    role: "CASHIER",
    date: "2026-12-28",
    slot: "AFTERNOON",
    duty: "ATTENDANT",
    posHolder: true,
    routeId: "r",
    plate: "51B-1",
    counter: " Quầy A ",
  });
  assert.equal(body.vehicle_plate, undefined);
  assert.equal(body.pos_holder, false);
  const onBus = buildAssignment({
    userId: "u",
    role: "CREW",
    date: "2026-12-28",
    slot: "MORNING",
    duty: "DRIVER",
    posHolder: false,
    routeId: "r",
    plate: " 51b-123.45 ",
    counter: "",
  });
  assert.equal(onBus.vehicle_plate, "51B-123.45");
  assert.equal(onBus.duty, "DRIVER");
  assert.equal(onBus.pos_holder, false);
  assert.equal(body.start_at, "2026-12-28T13:30:00+07:00");
  assert.equal(body.route_id, undefined);
  assert.equal(body.counter_location, "Quầy A");
  const a = { id: "1", user_id: "u", status: "CANCELLED", start_at: body.start_at } as never;
  assert.deepEqual(assignmentsOn([a], "u", "2026-12-28"), []);
  const crew = {
    role: "CREW",
    start_at: "2026-12-28T05:30:00+07:00",
    route: { ref: "150" },
  } as never;
  assert.deepEqual(cellText(crew), { tone: "morning", top: "Sáng", sub: "150" });
});

test("câu báo lỗi tiếng Việt", () => {
  assert.match(friendlyErrorMessage("HTTP_ERROR", "HTTP 500"), /Máy chủ/);
  assert.equal(errorText({ problem: { code: "MA_LA" } }, "Không lưu được."), "Không lưu được.");
  assert.equal(errorText(new Error("boom"), "Không lưu được."), "Không lưu được.");
});

function adminApi() {
  const tokens: TokenStore = { current: null };
  const invalid = { current: () => {} };
  const api = createAdminApi({ mode: "mock", baseUrl: "" }, tokens, invalid);
  async function signIn(username: string) {
    const step = await api.staffLogin("admin", username, "x");
    assert.ok("otp_required" in step);
    const done = await api.staffLogin("admin", username, "x", step.dev_otp, step.challenge_id);
    assert.ok(!("otp_required" in done));
    tokens.current = { access_token: done.access_token, refresh_token: done.refresh_token };
  }
  return { api, tokens, invalid, signIn };
}

test("một client dùng suốt: OTP xong đăng nhập được, một Admin tạo tài khoản Trung tâm có hiệu lực ngay", async () => {
  const { api, tokens, signIn } = adminApi();
  await signIn("admin1");
  const created = await api.createAdminUser(
    buildCreateRequest({
      fullName: "Bùi Thị X",
      phone: "0900000999",
      roles: managerRole("CENTER_BOTH").grants,
    }),
  );
  assert.equal(created.status, "ACTIVE");
  await assert.rejects(api.confirmAdminUser(created.id), (e) =>
    /không còn chờ xác nhận/.test(errorText(e, "")),
  );
  await api.logout("admin");
  tokens.current = null;
  await signIn("admin2");
  assert.equal((await api.getAdminUser(created.id)).status, "ACTIVE");
});

test("hết phiên gọi callback mới nhất qua ref, nhiều lời gọi chỉ refresh một lần", async () => {
  const { api, tokens, invalid, signIn } = adminApi();
  await signIn("it.samco");
  const before = tokens.current!.refresh_token;
  api.mock!.expireAccessTokens();
  await Promise.all([api.getAdminMe(), api.listAdminUsers(), api.listAdminCompanies()]);
  assert.notEqual(tokens.current!.refresh_token, before);

  let called = 0;
  invalid.current = () => (called += 1);
  api.mock!.endSessions();
  await Promise.allSettled([api.getAdminMe(), api.listAdminUsers()]);
  assert.equal(called, 1);
  assert.equal(tokens.current, null);
});

test("ô tiền: chỉ nhận chữ số hoặc nhóm đúng nghìn, tối đa một tỷ", () => {
  for (const [text, value] of [
    ["100000", 100000],
    ["100.000", 100000],
    ["100 000", 100000],
    ["100.000đ", 100000],
    [" 1.000.000.000 đ", 1_000_000_000],
    ["0", 0],
  ] as const)
    assert.equal(parseMoneyInput(text), value, text);
  for (const bad of ["", "100.5", "-100", "+5", "1.00.000", "100.000 000", "1,000", "0.100", "12a", "1000.000", "1000000001"])
    assert.equal(parseMoneyInput(bad), null, bad);
});

test("đổi hàm tải thì không trả dữ liệu, lỗi của bộ lọc trước", () => {
  const a = () => null;
  const b = () => null;
  const state = { source: a, data: 1, error: new Error("cũ"), loading: false };
  assert.equal(viewResource(state, a), state);
  assert.deepEqual(viewResource(state, b), { source: b, data: null, error: null, loading: true });
});

test("danh sách: bộ lọc mới bỏ dòng cũ, tải lại cùng bộ lọc thì giữ", async () => {
  let state!: ListState<number>;
  const list = createPagedList<number, { items: number[]; next_cursor: null }>((s) => (state = s));
  const first = async () => ({ items: [1], next_cursor: null });
  await list.reload(first);
  const same = list.reload();
  assert.deepEqual(state.items, [1]);
  await same;
  const next = list.reload(async () => ({ items: [2], next_cursor: null }));
  assert.deepEqual(state.items, []);
  await next;
  assert.deepEqual(state.items, [2]);
});

test("lật trang đến khi thấy hoặc hết danh sách", async () => {
  const seen: Array<string | undefined> = [];
  const page = async (cursor: string | undefined) => {
    seen.push(cursor);
    return cursor ? { items: [3, 4], next_cursor: null } : { items: [1, 2], next_cursor: "p2" };
  };
  assert.equal(await findInPages(page, (n) => n === 3), 3);
  assert.equal(await findInPages(page, (n) => n === 9), null);
  assert.deepEqual(await fetchAllPages(page), [1, 2, 3, 4]);
  assert.deepEqual(seen.slice(0, 2), [undefined, "p2"]);
});

test("biểu đồ đủ giờ liền nhau, gộp dải số thiếu, ca chưa xử lý lên trước", () => {
  assert.deepEqual(fillHours([{ hour: 7, rides: 2 }, { hour: 5, rides: 1 }]), [
    { hour: 5, rides: 1 },
    { hour: 6, rides: 0 },
    { hour: 7, rides: 2 },
  ]);
  const scan = (device_seq: number, missing: boolean) => ({
    scan_id: missing ? null : `s${device_seq}`,
    device_seq,
    scanned_at: null,
    method: null,
    route: null,
    vehicle_plate: null,
    direction: null,
    stop_name: null,
    note: null,
    missing,
  });
  assert.deepEqual(
    mergeMissing([scan(21, false), scan(22, true), scan(23, true), scan(24, true), scan(25, false), scan(27, true)]).map(
      (s) => s.seqLabel,
    ),
    ["21", "22 - 24", "25", "27"],
  );
  assert.deepEqual(
    unresolvedFirst([{ id: 1, resolution: "X" }, { id: 2, resolution: null }]).map((r) => r.id),
    [2, 1],
  );
});

test("câu lệch tiền, tiêu đề báo cáo, ngày và thời gian chờ", () => {
  const base = { difference: 0, force_closed: false, status: "DISCREPANCY" as const };
  assert.equal(diffHeadline(base), "Khớp tiền, máy đang bị nghi vấn");
  assert.equal(diffHeadline({ ...base, force_closed: true }), "Khớp (đóng cưỡng bức)");
  assert.equal(diffHeadline({ ...base, status: "RECONCILED" }), "Khớp đủ tiền");
  assert.equal(diffHeadline({ ...base, difference: -5000 }), "Thiếu 5.000đ");
  assert.deepEqual(reportHeading("2026-12-01", "2026-12-23", "2026-12-23", "Toàn hệ thống"), {
    title: "Báo cáo tháng 12/2026",
    subtitle: "Toàn hệ thống, đến 23/12",
  });
  assert.equal(
    reportHeading("2026-12-05", "2026-12-23", "2026-12-23", "A").title,
    "Báo cáo 05/12/2026 - 23/12/2026",
  );
  assert.equal(formatWeekdayDate("2026-12-23"), "Thứ Tư, 23/12/2026");
  assert.equal(formatBigMoney(7_942_000_000), "7,94 tỷ đồng");
  const now = new Date(2026, 11, 22, 10, 30);
  assert.equal(formatWaited(new Date(2026, 11, 21, 21, 10).toISOString(), now), "13 giờ");
  assert.equal(formatWaited(new Date(2026, 11, 22, 10, 0).toISOString(), now), "30 phút");
  assert.equal(formatWaited(new Date(2026, 11, 19, 10, 0).toISOString(), now), "3 ngày");
});

test("thay đổi tuyến không tự bật lại cách xuống đang bị tắt khẩn cấp", () => {
  const route = { ref: "150", name: "x", exit_methods_suspended: "APP,READER" };
  const form = { name: "x", fareGroupId: "fg", fareMode: "STOP_COUNT" as const, exitMethods: "APP,READER", reenable: [] as string[] };
  assert.equal("exit_methods_suspended" in buildRouteAfter(route, form), false);
  assert.equal("exit_methods_suspended" in buildRouteAfter({ ...route, exit_methods_suspended: null }, form), false);
  assert.equal(buildRouteAfter(route, { ...form, reenable: ["APP"] }).exit_methods_suspended, "READER");
  assert.equal(buildRouteAfter(route, { ...form, reenable: ["APP", "READER"] }).exit_methods_suspended, "");
});

test("thay đổi tuyến chỉ gửi tên khi tên thực sự đổi", () => {
  const route = { ref: "150", name: "Chợ Lớn - Tân Vạn", exit_methods_suspended: null };
  const form = { name: route.name, fareGroupId: "fg", fareMode: "FLAT" as const, exitMethods: "", reenable: [] as string[] };
  assert.equal("name" in buildRouteAfter(route, form), false);
  assert.equal("name" in buildRouteAfter(route, { ...form, name: `  ${route.name} ` }), false);
  assert.equal("name" in buildRouteAfter(route, { ...form, name: "  " }), false);
  assert.equal(buildRouteAfter(route, { ...form, name: " Tên mới " }).name, "Tên mới");
});

test("màn duyệt nêu rõ cách xuống sẽ được bật lại", () => {
  const before = { exit_methods_suspended: "APP,READER" };
  assert.deepEqual(reenabledMethods(before, { exit_methods_suspended: "READER" }), ["APP"]);
  assert.deepEqual(reenabledMethods(before, { exit_methods_suspended: "" }), ["APP", "READER"]);
  assert.deepEqual(reenabledMethods(before, { fare_mode: "FLAT" }), []);
  assert.equal(routeFieldText("exit_methods_suspended", ""), "Không tắt");
  assert.equal(routeFieldText("exit_methods", "NONE"), "Tắt hết");
  assert.equal(routeFieldLabel("fare_group_id"), "Nhóm giá");
  assert.equal(routeFieldLabel("fare_mode"), "Cách tính giá");
  assert.equal(routeFieldLabel("exit_methods"), "Cách xác nhận xuống");
  assert.equal(routeFieldText("fare_mode", "STOP_COUNT"), "Theo số trạm");
});

test("Trung tâm: mỗi phạm vi chỉ thấy menu và màn của mình, giữ cả hai thì gộp", () => {
  const paths = (scopes: CenterScope[]) =>
    getRoleMeta("MANAGER_CENTER", null, scopes).navItems.map((i) => i.path);
  const ops = paths(["CENTER_OPS"]);
  const care = paths(["CENTER_CARE"]);
  assert.ok(ops.includes("/center/routes") && !ops.includes("/center/complaints"));
  assert.ok(care.includes("/center/complaints") && !care.includes("/center/routes"));
  assert.ok(["/center/dashboard", "/center/sos", "/center/reports"].every((p) => ops.includes(p) && care.includes(p)));
  assert.deepEqual(new Set(paths(["CENTER_OPS", "CENTER_CARE"])), new Set([...ops, ...care]));
  assert.equal(resolveRoute("MANAGER_CENTER", "/center/complaints", "/center/dashboard", ["CENTER_OPS"]).kind, "forbidden");
  assert.equal(resolveRoute("MANAGER_CENTER", "/center/fares", "/center/dashboard", ["CENTER_CARE"]).kind, "forbidden");
  assert.equal(resolveRoute("MANAGER_CENTER", "/center/sos", "/center/dashboard", ["CENTER_CARE"]).kind, "page");
});

test("CSV chặn công thức và giữ dấu nháy kép", () => {
  assert.equal(toCsv([["=1+1", "+84", "-2", "@a", 'x "y"', "a=b"]]), `\uFEFF"'=1+1","'+84","'-2","'@a","x ""y""","a=b"`);
});

test("chuyển giao tuyến bắt chọn, không lùi ngày", () => {
  const ok = { routeId: "r", toCompanyId: "c", handoverDate: "2026-12-26", endsOn: "2027-12-26" };
  assert.equal(transferError(ok, "2026-12-26"), null);
  assert.ok(transferError({ ...ok, routeId: "" }, "2026-12-26"));
  assert.ok(transferError({ ...ok, handoverDate: "2026-12-25" }, "2026-12-26"));
  assert.ok(transferError({ ...ok, endsOn: "2026-12-25" }, "2026-12-26"));
  assert.ok(transferError({ ...ok, endsOn: "" }, "2026-12-26"));
  assert.equal(canReceiveRoute("SUSPENDED"), false);
  assert.equal(canReceiveRoute("TERMINATED"), false);
  assert.equal(canReceiveRoute("PENDING"), true);
});

test("đơn nghỉ nhiều ngày, hạn phù hiệu và người giữ máy POS", () => {
  assert.deepEqual(datesBetween("2026-12-30", "2027-01-02", 14), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.equal(datesBetween("2026-12-01", "2027-01-30", 14).length, 14);
  assert.equal(daysUntil("2026-12-26", "2026-12-26"), 0);
  assert.equal(daysUntil("2027-01-05", "2026-12-26"), 10);
  assert.deepEqual(partnerOf("ATTENDANT", true), { duty: "DRIVER", posHolder: false });
  assert.deepEqual(partnerOf("DRIVER", false), { duty: "ATTENDANT", posHolder: true });
  assert.deepEqual(partnerOf("ATTENDANT", false), { duty: "DRIVER", posHolder: true });
});

function makeCr(over: Partial<ChangeRequestItem>): ChangeRequestItem {
  return {
    id: "cr-1",
    kind: "FARE",
    complaint_id: null,
    company_id: null,
    target_key: "fare_group:fg-1",
    before: null,
    after: null,
    reason: "Lý do mẫu",
    decision_no: null,
    effective_from: "2027-01-05",
    created_by: "user-ops",
    created_by_name: "Quản lý Trung tâm",
    reviewed_by: null,
    reviewed_by_name: null,
    status: "PENDING",
    reject_reason: null,
    created_at: "2026-12-27T08:00:00Z",
    reviewed_at: null,
    ...over,
  };
}

test("C1: tiêu đề và bảng so sánh riêng cho cả 5 dạng yêu cầu COMPANY", () => {
  const transfer = makeCr({
    kind: "COMPANY",
    target_key: "route_transfer:r-150",
    effective_from: null,
    after: { to_company_id: "c-2", handover_date: "2027-01-15", ends_on: "2028-12-31", award_type: "ORDER" },
    company_change: {
      action: "ROUTE_TRANSFER",
      route: { id: "r-150", ref: "150", name: "Chợ Lớn – Tân Vạn" },
      from_company: { id: "c-1", name: "SAMCO" },
      to_company: { id: "c-2", name: "HTX 19/5" },
    },
  });
  assert.equal(summarizeChangeTitle(transfer), "Chuyển tuyến 150");
  const trRows = buildComparisonRows(transfer);
  assert.ok(trRows.some((r) => r.label === "Tuyến xe" && r.after.includes("150")));
  assert.ok(trRows.some((r) => r.label === "Đơn vị khai thác" && r.before === "SAMCO" && r.after === "HTX 19/5"));
  assert.ok(trRows.some((r) => r.label === "Ngày bàn giao" && r.after === "15/01/2027"));
  assert.match(confirmApproveDescription(transfer), /SAMCO sang HTX 19\/5/);

  const created = makeCr({
    kind: "COMPANY",
    target_key: "company:new:031999",
    effective_from: null,
    after: {
      name: "Vận tải Xanh",
      business_code: "031999",
      license_no: "GP-99",
      contract: { contract_no: "HD-01", starts_on: "2027-01-01", ends_on: "2028-12-31", route_ids: ["r-08"] },
    },
    company_change: {
      action: "NEW_COMPANY",
      company: { id: null, name: "Vận tải Xanh" },
      routes: [{ id: "r-08", ref: "08", name: "Bến xe Q8 – ĐHQG" }],
    },
  });
  assert.equal(summarizeChangeTitle(created), "Hồ sơ đơn vị mới: Vận tải Xanh");
  assert.ok(buildComparisonRows(created).some((r) => r.label === "Tuyến được giao" && r.after.includes("Tuyến 08")));

  const contract = makeCr({
    kind: "COMPANY",
    target_key: "company:c-1:contract",
    effective_from: null,
    after: { contract_no: "HD-02", starts_on: "2027-02-01", ends_on: "2029-01-31", route_ids: ["r-19"] },
    company_change: {
      action: "ADD_CONTRACT",
      company: { id: "c-1", name: "SAMCO" },
      routes: [{ id: "r-19", ref: "19", name: "Bến Thành – Linh Trung" }],
    },
  });
  assert.equal(summarizeChangeTitle(contract), "Thêm hợp đồng: SAMCO");
  assert.ok(buildComparisonRows(contract).some((r) => r.label === "Tuyến được giao" && r.after.includes("Tuyến 19")));

  const reopen = makeCr({
    kind: "COMPANY",
    target_key: "company:c-1:reopen",
    effective_from: null,
    company_change: { action: "REOPEN", company: { id: "c-1", name: "SAMCO" }, routes: [] },
  });
  assert.equal(summarizeChangeTitle(reopen), "Mở lại đơn vị: SAMCO");
  assert.ok(buildComparisonRows(reopen).some((r) => r.diff === "Mở lại"));

  const terminate = makeCr({
    kind: "COMPANY",
    target_key: "company:c-2:terminate",
    effective_from: null,
    after: { reason: "Hết hợp đồng" },
    company_change: { action: "TERMINATE", company: { id: "c-2", name: "HTX 19/5" }, routes: [] },
  });
  assert.equal(summarizeChangeTitle(terminate), "Chấm dứt đơn vị: HTX 19/5");
  assert.ok(buildComparisonRows(terminate).some((r) => r.diff === "Chấm dứt"));
});

test("C4 & C5: nhãn nút duyệt, điều kiện quá hạn và chặn tự duyệt", () => {
  const today = "2026-12-27";
  const futureFare = makeCr({ kind: "FARE", effective_from: "2027-01-01" });
  const todayPolicy = makeCr({ kind: "POLICY", effective_from: today });
  const pastRoute = makeCr({ kind: "ROUTE", effective_from: "2026-12-26" });
  const missingDate = makeCr({ kind: "POLICY", effective_from: null });
  const refund = makeCr({ kind: "REFUND", effective_from: null });
  const payee = makeCr({ kind: "PAYEE", effective_from: null });
  const transfer = makeCr({
    kind: "COMPANY",
    target_key: "route_transfer:r-1",
    effective_from: null,
    after: { handover_date: "2027-01-15" },
  });
  const terminate = makeCr({ kind: "COMPANY", target_key: "company:c-1:terminate", effective_from: null });

  assert.equal(approveButtonLabel(futureFare), "Duyệt, áp dụng từ 01/01");
  assert.equal(approveButtonLabel(refund), "Duyệt hoàn tiền (áp dụng ngay)");
  assert.equal(approveButtonLabel(payee), "Duyệt (áp dụng ngay)");
  assert.equal(approveButtonLabel(transfer), "Duyệt, bàn giao từ 15/01");
  assert.equal(approveButtonLabel(terminate), "Duyệt (áp dụng ngay)");

  assert.equal(isOverdueChangeRequest(futureFare, today), false);
  assert.equal(isOverdueChangeRequest(todayPolicy, today), true);
  assert.equal(isOverdueChangeRequest(pastRoute, today), true);
  assert.equal(isOverdueChangeRequest(missingDate, today), true);
  assert.equal(isOverdueChangeRequest(refund, today), false);
  assert.equal(isOverdueChangeRequest(payee, today), false);
  assert.equal(isOverdueChangeRequest(terminate, today), false);
  assert.equal(isOverdueChangeRequest({ ...todayPolicy, status: "APPROVED" }, today), false);

  assert.equal(canApproveChangeRequest(futureFare, "admin-1", today).ok, true);
  assert.equal(canApproveChangeRequest(todayPolicy, "admin-1", today).ok, false);
  assert.match(canApproveChangeRequest(todayPolicy, "admin-1", today).reason ?? "", /quá ngày hiệu lực/i);
  assert.equal(canApproveChangeRequest(futureFare, "user-ops", today).ok, false);
  assert.match(canApproveChangeRequest(futureFare, "user-ops", today).reason ?? "", /chính mình/i);
});

test("tong quan Admin, query string Bao cao va nhan tieng Viet nhat ky (K3)", () => {
  // Query string trong routing
  assert.equal(canAccessPath("ADMIN", "/admin/reports?tab=reconciliation&group=route"), true);
  assert.deepEqual(
    resolveRoute("ADMIN", "/admin/reports?tab=reconciliation&group=route", "/admin/dashboard"),
    { kind: "page", page: "admin-reports", id: null },
  );
  assert.deepEqual(
    resolveRoute("ADMIN", "/admin/sos?kind=FIRE#top", "/admin/dashboard"),
    { kind: "page", page: "admin-sos", id: null },
  );

  // parseReportQuery & buildReportSearch
  assert.deepEqual(parseReportQuery("?tab=reconciliation&group=route", "admin"), {
    tab: "reconciliation",
    group: "route",
  });
  assert.deepEqual(parseReportQuery("?tab=khong-hop-le&group=x", "admin"), {
    tab: "revenue",
    group: "company",
  });
  assert.deepEqual(parseReportQuery("?tab=counter_collections&group=company", "company"), {
    tab: "counter_collections",
    group: "route",
  });
  assert.equal(buildReportSearch("revenue", "route", "admin"), "?tab=revenue&group=route");
  assert.equal(buildReportSearch("adherence", "route", "admin"), "?tab=adherence");
  assert.equal(buildReportSearch("counter_collections", "company", "admin"), "?tab=counter_collections");

  // Bước 1 A1: ReportsPage chỉ mở tab đúng phạm vi và chặn URL tab bị cấm
  const opsOnly = [{ role: "MANAGER" as const, scope: "CENTER_OPS" as const }];
  const careOnly = [{ role: "MANAGER" as const, scope: "CENTER_CARE" as const }];
  const bothCenter = [...opsOnly, ...careOnly];
  assert.deepEqual(allowedReportTabs("center", opsOnly), [
    "revenue",
    "reconciliation",
    "adherence",
    "offline_sync",
    "service_quality",
  ]);
  assert.deepEqual(allowedReportTabs("center", careOnly), [
    "debt",
    "counter_collections",
    "complaints",
  ]);
  assert.equal(allowedReportTabs("center", bothCenter).length, 8);
  assert.equal(allowedReportTabs("admin", [{ role: "ADMIN", scope: null }]).length, 8);
  assert.equal(allowedReportTabs("company", [{ role: "MANAGER", scope: "COMPANY" }]).length, 6);

  assert.deepEqual(resolveReportQuery("", "center", careOnly).tab, "debt");
  assert.equal(resolveReportQuery("", "center", careOnly).forbidden, false);
  assert.equal(resolveReportQuery("?tab=revenue", "center", careOnly).forbidden, true);
  assert.equal(resolveReportQuery("?tab=service_quality", "center", careOnly).forbidden, true);
  assert.equal(resolveReportQuery("?tab=debt", "center", opsOnly).forbidden, true);
  assert.equal(resolveReportQuery("?tab=complaints", "center", opsOnly).forbidden, true);
  assert.equal(resolveReportQuery("?tab=complaints", "center", bothCenter).forbidden, false);
  assert.equal(resolveReportQuery("?tab=service_quality", "center", bothCenter).forbidden, false);
  assert.equal(resolveReportQuery("?tab=complaints", "company", [{ role: "MANAGER", scope: "COMPANY" }]).forbidden, true);

  // compare %: mau so <= 0 khong hien phan tram
  assert.equal(walletComparePercent(100_000, 0), null);
  assert.equal(walletComparePercent(100_000, -1), null);
  assert.equal(walletComparePercent(110_000, 100_000), 10);
  assert.equal(walletComparePercent(90_000, 100_000), -10);

  // Muc do dong co nhan tieng Viet
  assert.equal(CROWDING_META.LOW.label, "Vắng");
  assert.equal(CROWDING_META.MEDIUM.label, "Vừa");
  assert.equal(CROWDING_META.HIGH.label, "Đông");
  assert.equal(CROWDING_META.UNKNOWN.label, "Chưa có dữ liệu");

  // K3: nhan tieng Viet cho hanh dong & doi tuong, ma la giu nguyen
  assert.equal(auditActionLabel("CHANGE_REQUEST_APPROVE"), "Duyệt yêu cầu thay đổi");
  assert.equal(auditActionLabel("SHIFT_RECEIVE_CASH"), "Nhận tiền mặt bàn giao ca");
  assert.equal(auditActionLabel("CUSTOM_UNKNOWN_ACTION"), "CUSTOM_UNKNOWN_ACTION");
  assert.equal(auditEntityLabel("change_request"), "Yêu cầu thay đổi");
  assert.equal(auditEntityLabel("service_feedback"), "Phản ánh dịch vụ");
  assert.equal(auditEntityLabel("UNKNOWN_ENTITY"), "UNKNOWN_ENTITY");
});

test("Nhat ky: truoc/sau hien tieng Viet, khong con ma tho", () => {
  const fare = { before: { base_fare: 7000 }, after: { base_fare: 8000 } };
  assert.deepEqual(auditDiffRows(fare), [
    { key: "base_fare", label: "Giá vé lượt", before: "7.000đ", after: "8.000đ", changed: true },
  ]);
  assert.equal(auditSummary(fare), "Giá vé lượt: 7.000đ → 8.000đ");

  const policy = auditDiffRows({ before: { key: "CAP_DAY_RIDES", value: "4" }, after: { key: "CAP_DAY_RIDES", value: "3" } });
  assert.deepEqual(policy.map((r) => [r.label, r.before, r.after]), [
    ["Tham số", "Trần ngày tính bằng", "Trần ngày tính bằng"],
    ["Giá trị", "4 lượt", "3 lượt"],
  ]);

  const created = auditDiffRows({
    before: null,
    after: { status: "ACTIVE", valid_from: "2027-01-01", roles: [{ role: "MANAGER", scope: "CENTER_OPS" }], contract: { ends_on: "2028-12-31" } },
  });
  assert.deepEqual(created.map((r) => [r.label, r.before, r.after]), [
    ["Trạng thái", "—", "Đang hoạt động"],
    ["Hiệu lực từ", "—", "01/01/2027"],
    ["Vai trò", "—", "Vai trò: Quản lý, Phạm vi: Khai thác"],
    ["Đến ngày", "—", "31/12/2028"],
  ]);

  // Nhật ký chỉ ghi một phía: không được hiểu nhầm là đã xóa giá trị
  assert.equal(auditDiffRows({ before: { concession: "STUDENT" }, after: { ekyc_status: "REVOKED" } })[0].after, "Không ghi");
});

test("Don vi van tai: dieu kien hoat dong dung nguong cua server", () => {
  const base = { ready: false, missing: [], contract_started: true, managers_logged_in: 1, it_logged_in: 1, active_vehicles: 0 };
  assert.deepEqual(companyConditions(base).map((c) => c.ok), [true, false, true, false]);
  assert.ok(companyConditions({ ...base, managers_logged_in: 2, active_vehicles: 1 }).every((c) => c.ok));
});

test("Nhom A: so dien thoai, doi vai tro, ly do thu hoi va mock IT", async () => {
  // A1: chuẩn hóa & kiểm tra SĐT VN
  assert.equal(normalizePhone(" +84 912-345 678 "), "0912345678");
  assert.equal(isValidVnPhone("+84 912-345-678"), true);
  assert.equal(isValidVnPhone("091234567"), false);
  assert.equal(phoneValidationError(""), null);
  assert.ok(phoneValidationError("12345"));

  // A1–A4: mã lỗi mới đều có câu tiếng Việt
  for (const code of ["PHONE_INVALID", "PHONE_CHANGE_EXISTS", "ENROLLMENT_EXPIRED", "ROLE_IN_OPEN_SHIFT"]) {
    assert.notEqual(friendlyErrorMessage(code, "fallback"), "fallback", code);
  }

  // A4: mô tả thay đổi vai trò
  const same = describeStaffRoleChange([{ role: "CREW", scope: null }], [{ role: "CREW", scope: null }]);
  assert.equal(same.changed, false);
  const removed = describeStaffRoleChange(
    [
      { role: "CREW", scope: null },
      { role: "CASHIER", scope: null },
    ],
    [{ role: "CREW", scope: null }],
  );
  assert.equal(removed.changed, true);
  assert.deepEqual(removed.removed, ["Thu ngân"]);
  assert.match(removed.description, /đăng xuất/i);

  // A6: chưa chọn lý do thì buildReason trả null
  assert.equal(buildReason("", ""), null);
  assert.equal(buildReason("", "ghi chú"), null);

  // Kiểm thử luồng mock với vai trò IT
  const { api, signIn } = adminApi();
  await signIn("it.samco");

  // A7: IT không thấy giờ làm tuần
  const staff = await api.listAdminUsers();
  assert.ok(staff.items.length > 0);
  assert.ok(staff.items.every((u) => u.week_hours === null));

  // A1 + A2: mock từ chối SĐT sai và chặn đổi số khi đã có số chờ nếu không replace_pending
  await assert.rejects(
    api.createAdminUser({ phone: "123", full_name: "Sai", roles: [{ role: "CREW", scope: null }] }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "PHONE_INVALID",
  );
  await assert.rejects(
    api.requestAdminPhoneChange("user-samco-cashier1", { new_phone: "0988777666", reason: "Đổi" }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "PHONE_CHANGE_EXISTS",
  );
  const replaced = await api.requestAdminPhoneChange("user-samco-cashier1", {
    new_phone: "+84 988-777 666",
    reason: "Thay",
    replace_pending: true,
  });
  assert.ok(replaced.pending_phone?.endsWith("666"));

  // A4: bỏ vai trò CREW khi nhân viên đang mở ca CREW bị 409 ROLE_IN_OPEN_SHIFT
  await assert.rejects(
    api.updateAdminUser("user-samco-crew2", { roles: [{ role: "CASHIER", scope: null }] }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "ROLE_IN_OPEN_SHIFT",
  );

  // A5: IT tạo sự cố hộ bắt buộc chọn nhân viên cùng đơn vị
  await assert.rejects(
    api.createAdminSupportTicket({ kind: "DEVICE", description: "Thiếu người" }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "VALIDATION_ERROR",
  );
  await assert.rejects(
    api.createAdminSupportTicket({ kind: "DEVICE", description: "Đơn vị khác", for_user_id: "user-htx-crew1" }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "NOT_FOUND",
  );
  const createdTicket = await api.createAdminSupportTicket({
    kind: "DEVICE",
    description: "POS lỗi in",
    for_user_id: "user-samco-crew1",
  });
  assert.equal(createdTicket.user_id, "user-samco-crew1");
});

test("Nhom B: ho tro, nhat ky don vi va flash cho nghi viec", async () => {
  // B1: khóa Hoàn tất khi trống cách xử lý hoặc IT đang chờ quản lý còn pending_phone
  assert.equal(canResolveTicket({ status: "IN_PROGRESS", pending_phone: null }, "it", "  "), false);
  assert.equal(canResolveTicket({ status: "IN_PROGRESS", pending_phone: null }, "it", "Đã xử lý"), true);
  assert.equal(canResolveTicket({ status: "WAITING_MANAGER", pending_phone: "*******666" }, "it", "Xong"), false);
  assert.equal(canResolveTicket({ status: "WAITING_MANAGER", pending_phone: "*******666" }, "company", "Đã xác nhận"), true);
  assert.equal(canResolveTicket({ status: "WAITING_MANAGER", pending_phone: null }, "it", "Xong"), true);
  assert.match(ticketActionHint("OPEN") ?? "", /Nhận yêu cầu/);
  assert.match(ticketActionHint("WAITING_MANAGER") ?? "", /Quản lý đơn vị/);
  assert.equal(ticketActionHint("IN_PROGRESS"), null);
  assert.equal(ticketActionHint("RESOLVED"), null);

  // B3: vẽ hai lần vẫn còn thông báo, xóa rồi thì hết
  setFlash("/it/staff", "Đã cho Nguyễn Văn A nghỉ việc.");
  assert.equal(peekFlash("/it/staff"), "Đã cho Nguyễn Văn A nghỉ việc.");
  assert.equal(peekFlash("/it/staff"), "Đã cho Nguyễn Văn A nghỉ việc.");
  clearFlash("/it/staff");
  assert.equal(peekFlash("/it/staff"), null);

  // B1 + B2: mock trả 422 khi hoàn tất trống cách xử lý; nhật ký có sẵn mẫu, lọc theo nhóm/ngày và ghi thêm khi thao tác
  const { api, signIn } = adminApi();
  await signIn("it.samco");
  const tk = await api.createAdminSupportTicket({
    kind: "ACCOUNT",
    description: "Kiểm tra B1",
    for_user_id: "user-samco-crew1",
  });
  await assert.rejects(
    api.updateAdminSupportTicket(tk.id, { status: "RESOLVED", resolution: "   " }),
    (err: { problem?: { code?: string } }) => err.problem?.code === "VALIDATION_ERROR",
  );

  const allAudit = await api.listUnitAuditLogs();
  assert.ok(allAudit.items.length >= 4);
  const devAudit = await api.listUnitAuditLogs({ group: "device" });
  assert.ok(devAudit.items.length >= 1 && devAudit.items.every((l) => l.entity === "devices"));
  const sesAudit = await api.listUnitAuditLogs({ group: "session" });
  assert.ok(sesAudit.items.length >= 1 && sesAudit.items.every((l) => l.entity === "sessions"));
  const emptyRange = await api.listUnitAuditLogs({ from: "2020-01-01", to: "2020-01-02" });
  assert.equal(emptyRange.items.length, 0);

  // Thao tác cập nhật vai trò ghi thêm USER_UPDATE với roles_before/roles_after
  await api.updateAdminUser("user-samco-crew1", {
    roles: [
      { role: "CREW", scope: null },
      { role: "CASHIER", scope: null },
    ],
  });
  const accAudit = await api.listUnitAuditLogs({ group: "account" });
  assert.equal(accAudit.items[0].action, "USER_UPDATE");
  assert.deepEqual(accAudit.items[0].roles_before, ["CREW"]);
  assert.deepEqual(accAudit.items[0].roles_after, ["CREW", "CASHIER"]);
});

test("Nhom C: tim thiet bi q va mock yeu cau ho tro doi trang thai that", async () => {
  const { api, signIn } = adminApi();
  await signIn("it.samco");

  // C5: tìm thiết bị theo tên, mã ghép, người dùng
  const byName = await api.listAdminDevices({ q: "POS-08-01" });
  assert.equal(byName.items.length, 1);
  assert.equal(byName.items[0].id, "dev-pos-01");
  const byCode = await api.listAdminDevices({ q: "A7K92M" });
  assert.equal(byCode.items.length, 1);
  assert.equal(byCode.items[0].id, "dev-pos-pending-001");
  const byUser = await api.listAdminDevices({ q: "Lê Thu Hà" });
  assert.equal(byUser.items.length, 1);
  assert.equal(byUser.items[0].id, "dev-counter-01");

  // C6: yêu cầu mẫu đủ loại & trạng thái, máy của yêu cầu mẫu có trong danh sách thiết bị
  const allDevices = await api.listAdminDevices({ limit: 50 });
  const deviceIds = new Set(allDevices.items.map((d) => d.id));
  const tickets = await api.listAdminSupportTickets();
  assert.ok(tickets.items.length >= 5);
  assert.deepEqual(
    new Set(tickets.items.map((t) => t.kind)),
    new Set(["DEVICE", "ACCOUNT", "NETWORK", "OTHER"]),
  );
  assert.deepEqual(
    new Set(tickets.items.map((t) => t.status)),
    new Set(["OPEN", "IN_PROGRESS", "WAITING_MANAGER", "RESOLVED"]),
  );
  for (const t of tickets.items) {
    if (t.device_id) assert.ok(deviceIds.has(t.device_id), `Thiếu máy ${t.device_id}`);
  }

  // C6: thao tác trong yêu cầu hỗ trợ đổi trạng thái máy và tài khoản thật trong mock
  await api.updateAdminSupportTicket("st-1", { status: "IN_PROGRESS" });
  await api.runSupportTicketAction("st-1", {
    action: "APPROVE_DEVICE",
    device_id: "dev-pos-pending-001",
    name: "POS-DU-PHONG-01",
  });
  const afterApprove = await api.listAdminDevices({ q: "POS-DU-PHONG-01" });
  assert.equal(afterApprove.items.length, 1);
  assert.equal(afterApprove.items[0].status, "ACTIVE");

  // Mở khóa tài khoản trong st-2 (đang IN_PROGRESS) làm đổi trạng thái thật của user-samco-locked
  await api.runSupportTicketAction("st-2", { action: "UNLOCK" });
  const unlockedUser = await api.getAdminUser("user-samco-locked");
  assert.equal(unlockedUser.status, "ACTIVE");
});

test("D3 bảng giờ điều độ: tự nới khung, ca qua nửa đêm, xếp nhiều làn không đè nhau", () => {
  const workDate = "2026-12-27";
  const makeShift = (id: string, plate: string | null, start: string, end: string, counter: string | null = null) =>
    ({
      id,
      company_id: "comp-samco",
      user_id: `u-${id}`,
      user_name: `NV ${id}`,
      role: counter ? "CASHIER" : "CREW",
      duty: counter ? null : "ATTENDANT",
      route: counter ? null : { id: "route-150", ref: "150", name: "Tuyến 150" },
      vehicle_plate: plate,
      counter_location: counter,
      start_at: start,
      end_at: end,
      status: "PUBLISHED",
      shift_id: null,
      shift_status: null,
      planned_trips: 4,
      actual_trips: 0,
    }) as const;

  const shifts = [
    makeShift("s1", "51B-15001", "2026-12-27T05:30:00+07:00", "2026-12-27T13:30:00+07:00"),
    makeShift("s2", "51B-15001", "2026-12-27T05:30:00+07:00", "2026-12-27T13:30:00+07:00"), // tổ cùng xe -> làn 2
    makeShift("s3", "51B-15001", "2026-12-27T14:00:00+07:00", "2026-12-27T20:00:00+07:00"), // ghép được vào làn 1
    makeShift("s4", "51B-15002", "2026-12-27T21:30:00+07:00", "2026-12-28T01:30:00+07:00"), // ca qua nửa đêm
    makeShift("s5", null, "2026-12-27T06:00:00+07:00", "2026-12-27T14:00:00+07:00", "Quầy bến A"),
  ];

  const win = computeTimelineWindow(shifts as never, workDate);
  assert.ok(win.startHour <= 5);
  assert.ok(win.endHour >= 26, `Khung giờ phải nới qua 24h cho ca đêm, nhận ${win.endHour}`);

  // Ca qua nửa đêm phải nằm gọn trong [0, 100]% với bề rộng dương tương ứng 4 giờ
  const overnight = computeBarGeometry(shifts[3].start_at, shifts[3].end_at, workDate, win);
  assert.ok(overnight.leftPct > 50 && overnight.leftPct < 100);
  assert.ok(overnight.widthPct > 10 && overnight.leftPct + overnight.widthPct <= 100.1);

  // Vạch giờ hiện tại đúng tỷ lệ trong ngày và null khi khác ngày
  const midDayMs = Date.parse("2026-12-27T12:00:00+07:00");
  const pct = computeNowLinePct(midDayMs, workDate, win);
  assert.ok(pct !== null && pct > 0 && pct < 100);
  assert.equal(computeNowLinePct(midDayMs, "2026-12-28", win), null);

  // Nhóm theo xe / quầy, ca trùng giờ tách làn, ca nối tiếp dùng chung làn
  const rows = groupTimelineRows(shifts as never);
  const bus1 = rows.find((r) => r.label === "51B-15001");
  assert.equal(bus1?.lanes.length, 2);
  assert.equal(bus1?.lanes[0].length, 2);
  assert.equal(bus1?.lanes[1].length, 1);
  assert.ok(rows.some((r) => r.label === "Quầy bến A"));
});

test("A5 câu lỗi mới & chi tiết vi phạm mềm; D1 menu Quản lý đơn vị", () => {
  const softErr = {
    problem: { code: "SOFT_CONSTRAINT_WARNING", detail: "Vượt quá 10 giờ/ngày (12.0h > 10h)." },
  };
  assert.equal(softConstraintDetail(softErr), "Vượt quá 10 giờ/ngày (12.0h > 10h).");
  assert.equal(errorText(softErr, "fallback"), "Vượt quá 10 giờ/ngày (12.0h > 10h).");
  assert.equal(softConstraintDetail({ problem: { code: "STAFF_ON_LEAVE", detail: "x" } }), null);
  for (const code of [
    "ASSIGNMENT_IN_PAST",
    "STAFF_ON_LEAVE",
    "SHIFT_OVERLAP",
    "CONTRACT_ROUTE_FORBIDDEN",
    "NO_VEHICLES_AVAILABLE",
    "ABSENCE_EXPIRED",
    "PAY_RATE_BACKDATED",
    "VEHICLE_NOT_FOUND",
    "SHIFT_NOT_DEPOSITABLE",
    "ALREADY_VOIDED",
    "CORRECTION_EXCEEDS_ORIGINAL",
    "ADJUSTMENT_MONTH_OUT_OF_RANGE",
  ]) {
    assert.notEqual(errorText({ problem: { code } }, "FALLBACK"), "FALLBACK", `Thiếu câu lỗi cho ${code}`);
  }

  const meta = getRoleMeta("MANAGER_COMPANY", "SAMCO");
  const sections = [...new Set(meta.navItems.map((i) => i.section).filter(Boolean))];
  assert.deepEqual(sections, ["Tổng quan", "Điều độ", "Tiền ca", "Xe và máy", "Hỗ trợ, phản ánh"]);
  assert.equal(meta.navItems.find((i) => i.path === "/company/reports")?.section, "Tổng quan");
});

test("E1-E5 tach Trung tam: 3 tai khoan, mau tim man, URL nguoi kia bi cam va giu URL cu", () => {
  const opsSet = ["CENTER_OPS" as const];
  const careSet = ["CENTER_CARE" as const];
  const bothSet = ["CENTER_OPS" as const, "CENTER_CARE" as const];

  const mOps = getRoleMeta("MANAGER_CENTER", null, opsSet);
  const mCare = getRoleMeta("MANAGER_CENTER", null, careSet);
  const mBoth = getRoleMeta("MANAGER_CENTER", null, bothSet);

  // E1: ten vai tro va theme
  assert.equal(mOps.roleTitle, "Quản lý Khai thác");
  assert.equal(mOps.theme, "center");
  assert.equal(mCare.roleTitle, "Quản lý Vé và khách hàng");
  assert.equal(mCare.theme, "care");
  assert.equal(mBoth.roleTitle, "Quản lý Trung tâm");
  assert.equal(mBoth.scopeLabel, "Khai thác · Vé và khách hàng");
  assert.equal(mBoth.theme, "center");

  // E2: nhan vien va thiet bi roi menu chinh
  for (const m of [mOps, mCare, mBoth]) {
    const paths = m.navItems.map((i) => i.path);
    assert.equal(paths.includes("/center/staff"), false);
    assert.equal(paths.includes("/center/devices"), false);
  }

  // E2: moi pham vi chi thay trang cua minh trong menu & tim nhanh
  const opsPaths = new Set(mOps.navItems.map((i) => i.path));
  assert.ok(opsPaths.has("/center/routes") && opsPaths.has("/center/timetables") && opsPaths.has("/center/ops-settings"));
  assert.ok(opsPaths.has("/center/fares") && opsPaths.has("/center/companies") && opsPaths.has("/center/requests"));
  assert.equal(opsPaths.has("/center/complaints"), false);
  assert.equal(opsPaths.has("/center/review-flags"), false);
  assert.equal(opsPaths.has("/center/passengers"), false);
  assert.equal(opsPaths.has("/center/concessions"), false);
  assert.equal(opsPaths.has("/center/ekyc"), false);

  const carePaths = new Set(mCare.navItems.map((i) => i.path));
  assert.ok(carePaths.has("/center/complaints") && carePaths.has("/center/review-flags") && carePaths.has("/center/passengers"));
  assert.ok(carePaths.has("/center/concessions") && carePaths.has("/center/ekyc") && carePaths.has("/center/feedback"));
  assert.equal(carePaths.has("/center/routes"), false);
  assert.equal(carePaths.has("/center/fares"), false);
  assert.equal(carePaths.has("/center/companies"), false);
  assert.equal(carePaths.has("/center/requests"), false);

  // Go thang URL cua nguoi kia ra forbidden; URL cu (/center/staff, /center/devices) van mo duoc
  for (const careOnly of ["/center/complaints", "/center/review-flags", "/center/passengers", "/center/concessions", "/center/ekyc", "/center/feedback"]) {
    assert.equal(resolveRoute("MANAGER_CENTER", careOnly, mOps.defaultPath, opsSet).kind, "forbidden", `OPS phai bi chan o ${careOnly}`);
    assert.equal(resolveRoute("MANAGER_CENTER", careOnly, mCare.defaultPath, careSet).kind, "page", `CARE phai mo duoc ${careOnly}`);
  }
  for (const opsOnly of ["/center/routes", "/center/fares", "/center/timetables", "/center/companies", "/center/companies/comp-samco", "/center/requests", "/center/ops-settings", "/center/ops-referrals"]) {
    assert.equal(resolveRoute("MANAGER_CENTER", opsOnly, mCare.defaultPath, careSet).kind, "forbidden", `CARE phai bi chan o ${opsOnly}`);
    assert.equal(resolveRoute("MANAGER_CENTER", opsOnly, mOps.defaultPath, opsSet).kind, "page", `OPS phai mo duoc ${opsOnly}`);
  }
  for (const legacy of ["/center/staff", "/center/devices", "/center/sos", "/center/audit-logs", "/center/reports"]) {
    assert.equal(resolveRoute("MANAGER_CENTER", legacy, mOps.defaultPath, opsSet).kind, "page");
    assert.equal(resolveRoute("MANAGER_CENTER", legacy, mCare.defaultPath, careSet).kind, "page");
  }
});

test("nhom B web: trang thai SUSPENDED, canh bao lech gio > 5 phut, route chi tiet thiet bi va ma loi moi", () => {
  assert.deepEqual(deviceStatusMeta("SUSPENDED"), { label: "Tạm khóa", tone: "cho" });
  assert.equal(isClockSkewWarning(null), false);
  assert.equal(isClockSkewWarning(300_000), false);
  assert.equal(isClockSkewWarning(300_001), true);
  assert.equal(isClockSkewWarning(-300_001), true);
  assert.equal(formatClockOffset(null), "Chưa có dữ liệu");
  assert.equal(formatClockOffset(500), "Khớp giờ máy chủ");
  assert.equal(formatClockOffset(360_000), "Lệch 6 phút (máy chậm hơn máy chủ)");
  assert.equal(formatClockOffset(-95_000), "Lệch 1 phút 35 giây (máy nhanh hơn máy chủ)");

  assert.deepEqual(resolveRoute("IT", "/it/devices/dev-01", "/it/support"), {
    kind: "page",
    page: "it-device-detail",
    id: "dev-01",
  });
  assert.deepEqual(resolveRoute("MANAGER_COMPANY", "/company/devices/dev-01", "/company/dashboard"), {
    kind: "page",
    page: "company-device-detail",
    id: "dev-01",
  });
  assert.deepEqual(resolveRoute("MANAGER_CENTER", "/center/devices/dev-01", "/center/dashboard"), {
    kind: "page",
    page: "center-device-detail",
    id: "dev-01",
  });

  for (const code of [
    "DEVICE_SUSPENDED",
    "DEVICE_NOT_ACTIVE",
    "DEVICE_NOT_SUSPENDED",
    "VEHICLE_HAS_EXIT_READER",
    "VEHICLE_INACTIVE",
    "INVALID_DEVICE_KIND",
  ]) {
    assert.notEqual(friendlyErrorMessage(code, "__fallback__"), "__fallback__", code);
  }
});

test("thoi luong dai, ma rut gon va nhan tuyen trung so", () => {
  assert.equal(formatDurationMinutes(0), "0 phút");
  assert.equal(formatDurationMinutes(45), "45 phút");
  assert.equal(formatDurationMinutes(60), "1 giờ");
  assert.equal(formatDurationMinutes(135), "2 giờ 15 phút");
  assert.equal(formatDurationMinutes(1440), "1 ngày");
  assert.equal(formatDurationMinutes(25313), "17 ngày 13 giờ");
  assert.equal(formatDurationSeconds(40), "40 giây");
  assert.equal(formatDurationSeconds(25313 * 60), "17 ngày 13 giờ");

  assert.equal(formatClockOffset(25313 * 60 * 1000), "Lệch 17 ngày 13 giờ (máy chậm hơn máy chủ)");

  const uuid = "7281b5dd-1234-4567-89ab-cdef01234567";
  assert.equal(isUuid(uuid), true);
  assert.equal(isUuid("pass_price:WEEK:ALL"), false);
  assert.equal(shortRef(uuid), "7281b5dd…");
  assert.equal(shortRef("ABC-123"), "ABC-123");

  const dupes = duplicateRouteRefs([
    { ref: "03" },
    { ref: "03" },
    { ref: "150" },
  ]);
  assert.equal(dupes.has("03"), true);
  assert.equal(dupes.has("150"), false);
  assert.equal(formatRouteLabel({ ref: "03", name: "Bến Thành - Thạnh Lộc" }, dupes), "Tuyến 03 — Bến Thành - Thạnh Lộc");
  assert.equal(formatRouteLabel({ ref: "150", name: "Chợ Lớn - Ngã 3 Tân Vạn" }, dupes), "Tuyến 150");
});

test("khong lo ma ky thuat: co nghi van, tre em bi chan, tieu de yeu cau thay doi", () => {
  assert.equal(reviewFlagLabel("STOP_MISMATCH"), "Lệch số trạm chỉnh tay so với GPS");
  assert.equal(reviewFlagLabel("MOCK_LOCATION"), "Vị trí giả lập khi xuống xe");

  assert.equal(blockedItemLabel({ target_type: "CHILD_PASS", label: "a8f1c0e0" }), "Mã QR trẻ em a8f1c0e0");
  assert.equal(blockedItemLabel({ target_type: "CHILD_PASS", label: "Mã QR trẻ em a8f1c0e0" }), "Mã QR trẻ em a8f1c0e0");
  assert.equal(blockedItemLabel({ target_type: "CARD", label: "Thẻ 1234" }), "Thẻ 1234");

  const passReq = {
    id: "cr-pass",
    kind: "FARE",
    target_key: "pass_price:WEEK:ALL",
    status: "PENDING",
    before: { price: 50000 },
    after: { price: 60000, kind: "WEEK" },
    reason: "",
    effective_from: "2026-12-30",
    created_by: "u1",
    created_at: "2026-12-28T01:00:00Z",
  } as ChangeRequestItem;
  assert.equal(summarizeChangeTitle(passReq), "Giá vé tuần, mọi tuyến");

  const routeId = "7281b5dd-1234-4567-89ab-cdef01234567";
  const routeReq = {
    id: "cr-route",
    kind: "ROUTE",
    target_key: `route:${routeId}`,
    status: "PENDING",
    before: { fare_mode: "FLAT" },
    after: { fare_mode: "STOP_COUNT" },
    reason: "",
    effective_from: "2026-12-30",
    created_by: "u1",
    created_at: "2026-12-28T01:00:00Z",
  } as ChangeRequestItem;
  assert.equal(
    summarizeChangeTitle(routeReq, new Map([[routeId, { ref: "150", name: "Chợ Lớn - Tân Vạn" }]])),
    "Tuyến 150: Cách tính giá",
  );
  assert.equal(summarizeChangeTitle(routeReq), "Tuyến: Cách tính giá");
});

test("phan trang client va gop ca nop ngan hang theo ngay", () => {
  const empty = paginate([], 1, 10);
  assert.deepEqual(empty, { pageItems: [], totalPages: 1, currentPage: 1, from: 0, to: 0 });

  const p2 = paginate([1, 2, 3, 4, 5], 2, 2);
  assert.deepEqual(p2, { pageItems: [3, 4], totalPages: 3, currentPage: 2, from: 3, to: 4 });

  const clamped = paginate([1, 2, 3], 99, 2);
  assert.deepEqual(clamped, { pageItems: [3], totalPages: 2, currentPage: 2, from: 3, to: 3 });

  const groups = groupShiftsByDay([
    { shift_id: "s1", staff_name: "An", role: "CREW", opened_at: "2026-12-26T20:00:00Z", closed_at: null, amount: 100000 },
    { shift_id: "s2", staff_name: "Bình", role: "CASHIER", opened_at: "2026-12-27T01:00:00Z", closed_at: null, amount: 250000 },
    { shift_id: "s3", staff_name: "Chi", role: "CREW", opened_at: "2026-12-26T02:00:00Z", closed_at: null, amount: 50000 },
  ]);
  // 2026-12-26T20:00Z là 2026-12-27T03:00 giờ Việt Nam
  assert.equal(groups.length, 2);
  assert.equal(groups[0].day, "2026-12-27");
  assert.equal(groups[0].totalAmount, 350000);
  assert.equal(groups[1].day, "2026-12-26");
  assert.equal(groups[1].totalAmount, 50000);

  const pickedAll = toggleDayShifts(["s3"], groups[0], true);
  assert.deepEqual(pickedAll.sort(), ["s1", "s2", "s3"]);
  const clearedDay = toggleDayShifts(pickedAll, groups[0], false);
  assert.deepEqual(clearedDay, ["s3"]);
});
