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

test("D2 company-attention: chi MANAGER:COMPANY, dung thu tu uu tien, cho quan ly khac, tach don vi", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const admin1 = await admin("admin1", opt);
  const center = await admin("ql.trungtam", opt);
  const it = await admin("it.samco", opt);
  const samco1 = await admin("ql.samco1", opt);
  const samco2 = await admin("ql.samco2", opt);
  const htx1 = await admin("ql.htx1", opt);

  await assert.rejects(() => admin1.getCompanyAttention(), code("FORBIDDEN"));
  await assert.rejects(() => center.getCompanyAttention(), code("FORBIDDEN"));
  await assert.rejects(() => it.getCompanyAttention(), code("FORBIDDEN"));

  const att1 = await samco1.getCompanyAttention();
  const att2 = await samco2.getCompanyAttention();
  const attHtx = await htx1.getCompanyAttention();

  const order = [
    "SOS",
    "SHIFT_NEEDS_REPLACEMENT",
    "PENDING_DEVICE",
    "OVERDUE_CASH",
    "DISCREPANCY_SHIFT",
    "PENDING_ABSENCE",
    "PENDING_PAY_ADJUSTMENT",
    "PENDING_PHONE_CHANGE",
    "OPEN_FEEDBACK",
  ];
  const indices = att1.items.map((i) => order.indexOf(i.kind));
  assert.ok(indices.every((idx) => idx >= 0));
  for (let i = 1; i < indices.length; i++) {
    assert.ok(indices[i] >= indices[i - 1], `Sai thu tu uu tien: ${att1.items.map((x) => x.kind).join(", ")}`);
  }

  // padj-2 do ql.samco2 tao -> ql.samco2 thay waiting_other_manager=true, ql.samco1 thay false
  const pay1 = att1.items.find((x) => x.id === "pay:padj-2");
  const pay2 = att2.items.find((x) => x.id === "pay:padj-2");
  assert.equal(pay1?.waiting_other_manager, false);
  assert.equal(pay2?.waiting_other_manager, true);
  assert.ok(att1.counts.payroll >= 1);
  assert.equal(att2.counts.payroll, 0);

  // HTX khong thay viec nao cua SAMCO
  assert.equal(attHtx.items.some((x) => x.id.includes("samco") || x.id === "pay:padj-2"), false);
  assert.equal(attHtx.counts.sos, 0);
});

test("E & B7 mock: sinh ca dung ngay, bao vang/bo bao vang, doi xe, chuyen chuyen giua hai ca", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const mgr = await admin("ql.samco1", opt);

  // Sinh ca vao ngay tuong lai khong trung seed hom nay
  const futureDate = "2027-06-15";
  const gen = await mgr.generateShifts({ route_id: "route-150", work_date: futureDate, num_vehicles: 2 });
  assert.equal(gen.items.length, 2);
  const [s1, s2] = gen.items;

  const dayList = await mgr.getDispatchToday({ date: futureDate });
  assert.ok(dayList.items.some((x) => x.id === s1.id));
  assert.ok(dayList.items.some((x) => x.id === s2.id));

  // Gan nhan vien roi bao vang -> bo bao vang
  await mgr.assignShift(s1.id, { user_id: "user-samco-crew1" });
  await mgr.markShiftAbsent(s1.id, "Ban dot xuat");
  let after = (await mgr.getDispatchToday({ date: futureDate })).items.find((x) => x.id === s1.id);
  assert.equal(after?.status, "NEEDS_REPLACEMENT");
  await mgr.unmarkShiftAbsent(s1.id);
  after = (await mgr.getDispatchToday({ date: futureDate })).items.find((x) => x.id === s1.id);
  assert.equal(after?.status, "PUBLISHED");

  // B7: chuyen 1 chuyen du kien tu s1 sang s2
  const trips1 = await mgr.listShiftTrips(s1.id);
  assert.equal(trips1.items.length, 2);
  const moved = await mgr.moveShiftTrips(s2.id, [trips1.items[0].id]);
  assert.equal(moved.planned_trip_count, 3);
  assert.equal((await mgr.listShiftTrips(s1.id)).items.length, 1);
});
