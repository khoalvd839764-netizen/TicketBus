import assert from "node:assert/strict";
import test from "node:test";
import { admin, code, L, mk, pos } from "./helpers";

/* eslint-disable @typescript-eslint/no-explicit-any */
test("attention: chi ADMIN xem duoc, tu loai tai khoan va de nghi doi so do chinh minh tao", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const admin1 = await admin("admin1", opt);
  const admin2 = await admin("admin2", opt);
  const center = await admin("ql.trungtam", opt);
  const mgr = await admin("ql.samco1", opt);
  const it = await admin("it.samco", opt);

  await assert.rejects(() => mk("admin").getDashboardAttention(), code("MISSING_TOKEN"));
  await assert.rejects(() => center.getDashboardAttention(), code("FORBIDDEN"));
  await assert.rejects(() => mgr.getDashboardAttention(), code("FORBIDDEN"));
  await assert.rejects(() => it.getDashboardAttention(), code("FORBIDDEN"));

  const a1 = await admin1.getDashboardAttention();
  const a2 = await admin2.getDashboardAttention();
  // Seed co user-center-pending do admin1 tao
  assert.equal(a1.pending_users, 0);
  assert.equal(a2.pending_users, 1);
  // Seed co de nghi doi so cua thu ngan do IT tao: khong tinh cho Admin
  assert.equal(a1.pending_phone_changes, 0);
  assert.equal(a2.pending_phone_changes, 0);
  assert.equal(typeof a1.as_of, "string");
  assert.ok(a1.change_requests.total >= 2);
  assert.equal(a1.change_requests.overdue, 0);

  // admin1 de nghi doi so cho ql.samco1 va chinh admin2: admin1 khong dem, admin2 dem ca 2
  const samco1 = (await admin1.listAdminUsers({ q: "ql.samco1" })).items[0];
  const admin2User = (await admin1.listAdminUsers({ q: "admin2" })).items[0];
  await admin1.requestAdminPhoneChange(samco1.id, { new_phone: "0988888001", reason: "đổi số" });
  await admin1.requestAdminPhoneChange(admin2User.id, { new_phone: "0988888002", reason: "đổi số" });

  assert.equal((await admin1.getDashboardAttention()).pending_phone_changes, 0);
  assert.equal((await admin2.getDashboardAttention()).pending_phone_changes, 2);
});

test("K1: mock cho ADMIN xem hai API danh sach SOS, van chan ack va resolve", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const crew = await pos(opt);
  const adm = await admin("admin1", opt);
  const mgr = await admin("ql.samco1", opt);
  const incId = `sos-k1-${Date.now()}`;

  await crew.raisePosIncident({ id: incId, shift_id: "shift-mock-001", kind: "BREAKDOWN", pressed_at: new Date().toISOString() });

  try {
    const open = await adm.listOpenIncidents();
    const history = await adm.listIncidentHistory();
    assert.ok(open.items.some((x) => x.id === incId));
    assert.ok(history.items.some((x) => x.id === incId));
    assert.ok((await adm.getDashboardAttention()).open_sos >= 1);

    await assert.rejects(() => adm.ackIncident(incId), code("FORBIDDEN"));
    await assert.rejects(() => adm.resolveIncident(incId, "không được phép"), code("FORBIDDEN"));
  } finally {
    await mgr.resolveIncident(incId, "đã xử lý xong");
  }
});

test("company_change: mock tra them ten tuyen va don vi cho route_transfer ma khong doi after", async () => {
  const adm = await admin("ql.trungtam");
  const detail = await adm.getChangeRequest("cr-mock-3");
  assert.equal(detail.kind, "COMPANY");
  assert.equal(detail.after?.to_company_id, "comp-htx");
  assert.equal(detail.company_change?.action, "ROUTE_TRANSFER");
  assert.equal(detail.company_change?.route?.ref, "150");
  assert.equal(detail.company_change?.from_company?.id, "comp-samco");
  assert.equal(detail.company_change?.to_company?.id, "comp-htx");

  const list = await adm.listChangeRequests({ kind: "COMPANY" });
  const found = list.items.find((x) => x.id === "cr-mock-3");
  assert.equal(found?.company_change?.route?.ref, "150");
});
