import assert from "node:assert/strict";
import test from "node:test";
import type { AdminMe } from "@ticketbus/api-client";
import { createAdminApi, type TokenStore } from "../src/features/auth/api";
import { derivePrimaryRole, getRoleMeta, type PrimaryRole } from "../src/features/auth/roles";
import { canAccessPath, resolveRoute } from "../src/features/auth/routing";
import { INITIAL_SESSION, sessionReducer } from "../src/features/auth/session";
import { createSingleFlight } from "../src/features/auth/singleFlight";
import { errorText, friendlyErrorMessage } from "../src/features/errors";
import {
  addDaysIso,
  ensureMaskedPhone,
  formatCountdown,
  formatPairing,
  formatRecent,
  getMondayOfWeek,
} from "../src/features/format";
import { createPagedList, debounce, type ListState } from "../src/features/list/pagedList";
import { assignmentsOn, buildAssignment, cellText } from "../src/features/schedule/week";
import {
  buildCreateRequest,
  buildReason,
  choiceFromRoles,
  MANAGER_ROLE_OPTIONS,
  managerRole,
  staffGrants,
} from "../src/features/staff/forms";
import { staffPermissions } from "../src/features/staff/permissions";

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
  assert.equal(derivePrimaryRole([{ role: "MANAGER", scope: "CENTER" }]), "MANAGER_CENTER");
  assert.equal(derivePrimaryRole([{ role: "MANAGER", scope: "COMPANY" }]), "MANAGER_COMPANY");
  assert.equal(derivePrimaryRole([{ role: "CREW", scope: null }]), null);
  for (const opt of MANAGER_ROLE_OPTIONS) assert.equal(choiceFromRoles([opt.grant]), opt.key);
  assert.equal(managerRole("MANAGER_CENTER").needsSecondAdmin, true);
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
  const now = new Date(2026, 11, 22, 12);
  assert.equal(formatRecent(new Date(2026, 11, 22, 8, 10).toISOString(), now), "Hôm nay 08:10");
  assert.equal(formatRecent(new Date(2026, 11, 21, 17, 45).toISOString(), now), "Hôm qua 17:45");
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

test("một client dùng suốt: OTP xong đăng nhập được, admin2 xác nhận được tài khoản admin1 tạo", async () => {
  const { api, tokens, signIn } = adminApi();
  await signIn("admin1");
  const created = await api.createAdminUser(
    buildCreateRequest({
      fullName: "Bùi Thị X",
      phone: "0900000999",
      roles: [managerRole("MANAGER_CENTER").grant],
    }),
  );
  assert.equal(created.status, "PENDING");
  await assert.rejects(api.confirmAdminUser(created.id), (e) =>
    /do chính mình/.test(errorText(e, "")),
  );
  await api.logout("admin");
  tokens.current = null;
  await signIn("admin2");
  assert.equal((await api.confirmAdminUser(created.id)).status, "ACTIVE");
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
