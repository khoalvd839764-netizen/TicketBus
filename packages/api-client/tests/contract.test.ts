import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ApiError, createApiClient, MOCK_ROUTES } from "../src";
import { admin, code, L, mk, passenger, pos, posProof } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */
export const repoRoot = path.resolve(__dirname, "../../../../../..");
const read = (p: string) => fs.readFileSync(path.join(repoRoot, p), "utf8");

function docRows() {
  return read("docs/06-api/moc-1.md")
    .split("\n")
    .filter((l) => /^\|\s*(GET|POST|PATCH|PUT|DELETE)\s*\|/.test(l))
    .map((l) => {
      const [, method, pattern, role, screens, pkg, codes, status] = l.split("|").map((c) => c.trim());
      return { method, pattern: pattern.replace(/`/g, ""), role, screens, pkg, codes, status };
    });
}

test("B vai tro o docs khop bang dinh tuyen cua ban gia lap", () => {
  const mine = new Map((MOCK_ROUTES as any[]).map((r) => [`${r.method} ${r.pattern}`, r.roles]));
  for (const row of docRows()) {
    const roles = mine.get(`${row.method} ${row.pattern}`);
    assert.ok(Array.isArray(roles), `${row.method} ${row.pattern} khong co roles`);
    const doc = [...row.role.matchAll(/`([A-Z_:]+)`/g)].map((m) => m[1]);
    assert.deepEqual([...roles].sort(), doc.sort(), `${row.method} ${row.pattern}`);
  }
});

function sources(dir: string): string {
  return fs
    .readdirSync(path.join(repoRoot, dir), { withFileTypes: true })
    .map((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.(py|conf)$/.test(e.name) ? read(`${dir}/${e.name}`) : ""))
    .join("\n");
}

test("B7 moi ma loi o dong Da co deu co trong backend/app hoac gateway", () => {
  const src = sources("backend/app") + sources("gateway");
  const shared = read("docs/06-api/moc-1.md").match(/^Mã chung của endpoint cần phiên:(.*)$/m);
  assert.ok(shared, "thieu dong ma chung");
  const rows = docRows().filter((r) => r.status.startsWith("Đã có"));
  assert.ok(rows.length > 15);
  const missing = new Set<string>();
  for (const text of [shared[1], ...rows.map((r) => r.codes)]) {
    for (const m of text.matchAll(/`([A-Z][A-Z_]+)`/g)) {
      if (!new RegExp(`["']${m[1]}["']`).test(src)) missing.add(m[1]);
    }
  }
  assert.deepEqual([...missing], []);
});

test("B8 gateway tra 429 problem+json", () => {
  const conf = read("gateway/nginx.conf");
  assert.match(conf, /limit_req_status 429;/);
  assert.match(conf, /"code":"RATE_LIMITED"/);
});

test("B1 du lieu tham chieu theo phien ban", async () => {
  const api = (await pos()) as any;
  const full = await api.getPosReference({ assignment_id: "assign-001" });
  const by = new Map(full.items.map((i: any) => [i.kind, i]));
  assert.equal((by.get("BLACKLIST") as any).data.full, true);
  const known = Object.fromEntries(full.items.map((i: any) => [i.kind, i.version]));
  assert.deepEqual((await api.getPosReference({ assignment_id: "assign-001", known })).items, []);
  const old = await api.getPosReference({ assignment_id: "assign-001", known: { ...known, BLACKLIST: known.BLACKLIST - 1 } });
  assert.deepEqual(old.items.map((i: any) => i.kind), ["BLACKLIST"]);
  assert.equal(old.items[0].data.full, false);
  assert.ok(old.items[0].data.upserts.length + old.items[0].data.removals.length > 0);
});

test("B2 claim: nonce gan voi khoa, cho duyet roi nhan token", async () => {
  const server = L.createMockServer({ scenario: "device_pending" });
  const api = mk("pos", { mockServer: server } as any) as any;
  const pending = await api.posLogin({ username: "soatve.08", password: "x", device: await posProof(api, "new-key") });
  assert.equal(pending.device_status, "PENDING");
  const other = await posProof(api, "other-key");
  await assert.rejects(() => api.claimPosEnrollment(pending.enrollment_id, other), code("DEVICE_PROOF_INVALID"));
  await assert.rejects(
    async () => api.claimPosEnrollment(pending.enrollment_id, { ...(await posProof(api, "new-key")), challenge_id: "x" }),
    code("DEVICE_PROOF_INVALID"),
  );
  const still = await api.claimPosEnrollment(pending.enrollment_id, await posProof(api, "new-key"));
  assert.equal(still.device_status, "PENDING");
  await assert.rejects(() => api.listPosShiftAssignments());

  const it = (await admin("it.samco", { mockServer: server } as any)) as any;
  const list = await it.listAdminDevices({ status: "PENDING" });
  const dev = list.items.find((d: any) => d.pairing_code === pending.pairing_code);
  await it.approveAdminDevices({ items: [{ device_id: dev.id, name: "POS-099" }] });
  const ok = await api.claimPosEnrollment(pending.enrollment_id, await posProof(api, "new-key"));
  assert.equal(ok.device_status, "ACTIVE");
  for (const k of ["access_token", "hmac_key", "cccd_hash_key"]) assert.ok(ok[k], k);
  assert.ok(ok.device.certificate);
  await api.listPosShiftAssignments();
});

test("B2 claim bi tu choi va qua han; C6 bo dieu khien duyet", async () => {
  const api = mk("pos", { mockScenario: "device_pending" }) as any;
  const login = async (key: string) =>
    api.posLogin({ username: "soatve.08", password: "x", device: await posProof(api, key) });
  const a = await login("k-a");
  api.mock.rejectDevice(a.enrollment_id, "khong phai may cua don vi");
  await assert.rejects(async () => api.claimPosEnrollment(a.enrollment_id, await posProof(api, "k-a")), code("DEVICE_REJECTED"));
  const b = await login("k-b");
  api.mock.approveDevice(b.enrollment_id);
  assert.equal((await api.claimPosEnrollment(b.enrollment_id, await posProof(api, "k-b"))).device_status, "ACTIVE");
  const c = await login("k-c");
  const real = Date.now;
  Date.now = () => real() + 25 * 3600 * 1000;
  try {
    await assert.rejects(async () => api.claimPosEnrollment(c.enrollment_id, await posProof(api, "k-c")), code("ENROLLMENT_EXPIRED"));
  } finally {
    Date.now = real;
  }
});

test("B3 PREPARED khong co chung chi", async () => {
  const api = mk("pos") as any;
  const res = await api.posLogin({ username: "it.samco", password: "x", device: await posProof(api, "it-key"), device_name: "POS-100" });
  assert.equal(res.device_status, "PREPARED");
  assert.equal("certificate" in res.device, false);
  assert.equal("access_token" in res, false);
});

test("B4 C6 doi dien thoai can OTP rieng", async () => {
  const api = (await passenger({ mockScenario: "device_change_required" })) as any;
  const reg = async (change?: unknown) => {
    const ch = await api.createPassengerDeviceChallenge("pax-key-2");
    return api.registerPassengerDevice({ public_key: "pax-key-2", challenge_id: ch.challenge_id, signature: "s", device_label: "M2", change });
  };
  await assert.rejects(() => reg(), code("DEVICE_CHANGE_REQUIRED"));
  const otp = await api.requestPassengerDeviceChangeOtp();
  await assert.rejects(() => reg({ challenge_id: otp.challenge_id, code: "000000" }), code("OTP_WRONG"));
  assert.ok((await reg({ challenge_id: otp.challenge_id, code: otp.dev_otp })).certificate);
});

test("B5 the, tim kiem, tu choi doi so, don vi, sai don vi, Excel, loc, huy ca", async () => {
  const center = (await admin("ql.trungtam")) as any;
  const cards = await center.listAdminCards();
  assert.ok(cards.items.length >= 3);
  const one = cards.items[1];
  const found = await center.listAdminCards({ q: one.uid_suffix });
  assert.deepEqual(found.items.map((c: any) => c.id), [one.id]);
  assert.equal((await center.listDebtAccounts({ q: "0910000003" })).items.length, 1);
  assert.equal((await center.listDebtAccounts({ q: "0999999999" })).items.length, 0);
  assert.equal((await center.listBlockedItems({ q: "0910000003" })).items.length, 1);
  assert.equal((await center.listReviewFlags({ status: "CONFIRMED" })).items.every((f: any) => f.status === "CONFIRMED"), true);

  const mgr = (await admin("ql.samco1")) as any;
  const users = await mgr.listAdminUsers();
  const pending = users.items.find((u: any) => u.pending_phone);
  assert.ok(pending.pending_phone_requested_by_name);
  const rejected = await mgr.rejectAdminPhoneChange(pending.id, { reason: "khong dung" });
  assert.equal(rejected.pending_phone, null);
  const list = await mgr.listAdminAssignments();
  const monday = list.items[0].start_at.slice(0, 10);
  assert.equal((await mgr.listAdminAssignments({ week_start: "2000-01-03" })).items.length, 0);
  assert.ok(monday);
  const cancelled = await mgr.cancelAdminAssignment(list.items.find((a: any) => a.status === "PUBLISHED").id);
  assert.equal(cancelled.status, "CANCELLED");

  const boss = (await admin("admin1")) as any;
  const companies = await boss.listAdminCompanies();
  assert.ok(companies.items.length >= 2 && companies.items[0].manager_count >= 0);
  const file = await boss.downloadReport("revenue", { from: "2026-01-01", to: "2026-12-31", group_by: "company" });
  assert.equal(file.type, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.ok(file.size > 0);
  await boss.sendAdminPasswordResetLink((await boss.listAdminUsers()).items[0].id);

  await mgr.reportWrongCompany({ claimed_company_id: companies.items[1].id });
  await assert.rejects(() => mgr.getAdminMe());
});

test("B6 nap tien chong gui trung", async () => {
  const api = (await passenger()) as any;
  const before = (await api.getPassengerHome()).balance;
  const a = await api.createTopupOrder({ amount: 50000, gateway: "MOMO" }, "idem-1");
  const b = await api.createTopupOrder({ amount: 50000, gateway: "MOMO" }, "idem-1");
  assert.equal(a.id, b.id);
  assert.equal(a.status, "PENDING");
  await api.getTopupOrder(a.id);
  await api.getTopupOrder(a.id);
  assert.equal((await api.getPassengerHome()).balance, before + 50000);
});

test("B2 claim chi cap token mot lan, qua han thi khong cap du da duyet", async () => {
  const api = createApiClient({ baseUrl: "http://mock.local", mode: "mock", client: "pos", mockScenario: "device_pending" });
  const proof = async (public_key: string) => {
    const { challenge_id } = await api.createPosDeviceChallenge(public_key);
    return { public_key, challenge_id, signature: "sig" };
  };
  const enroll = async (key: string) => {
    const res = await api.posLogin({ username: "soatve.08", password: "x", device: await proof(key) });
    assert.equal(res.device_status, "PENDING");
    return (res as { enrollment_id: string }).enrollment_id;
  };
  const first = await enroll("khoa-mot-lan");
  api.mock!.approveDevice();
  assert.equal((await api.claimPosEnrollment(first, await proof("khoa-mot-lan"))).device_status, "ACTIVE");
  // Lần sau phải đăng nhập bằng mật khẩu
  const again = await proof("khoa-mot-lan");
  await assert.rejects(api.claimPosEnrollment(first, again), (e: unknown) => e instanceof ApiError && e.problem.code === "NOT_FOUND");

  const late = await enroll("khoa-qua-han");
  api.mock!.approveDevice();
  const realNow = Date.now;
  Date.now = () => realNow() + 25 * 3600 * 1000;
  try {
    const lateProof = await proof("khoa-qua-han");
    await assert.rejects(
      api.claimPosEnrollment(late, lateProof),
      (e: unknown) => e instanceof ApiError && e.problem.code === "ENROLLMENT_EXPIRED",
    );
  } finally {
    Date.now = realNow;
  }
});
