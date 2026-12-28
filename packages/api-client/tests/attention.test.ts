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
  // Đã bỏ tài khoản chờ Admin thứ hai khỏi seed
  assert.equal(a1.pending_users, 0);
  assert.equal(a2.pending_users, 0);
  // Seed co de nghi doi so cua thu ngan do IT tao: khong tinh cho Admin
  assert.equal(a1.pending_phone_changes, 0);
  assert.equal(a2.pending_phone_changes, 0);
  assert.equal(typeof a1.as_of, "string");
  assert.ok(a1.change_requests.total >= 2);
  assert.equal(a1.change_requests.overdue, 0);

  // Admin đổi số của ql.samco1 và admin2: có hiệu lực ngay, không tạo pending_phone_changes
  const samco1 = (await admin1.listAdminUsers({ q: "ql.samco1" })).items[0];
  const admin2User = (await admin1.listAdminUsers({ q: "admin2" })).items[0];
  const res1 = await admin1.requestAdminPhoneChange(samco1.id, { new_phone: "0988888001", reason: "đổi số" });
  const res2 = await admin1.requestAdminPhoneChange(admin2User.id, { new_phone: "0988888002", reason: "đổi số" });
  assert.equal(res1.pending_phone, null);
  assert.equal(res2.pending_phone, null);
  assert.equal(res1.phone, "*******001");
  assert.equal(res2.phone, "*******002");
  assert.equal((await admin1.getDashboardAttention()).pending_phone_changes, 0);
  // Phiên cũ của admin2 bị thu hồi ngay sau khi đổi số
  await assert.rejects(() => admin2.getDashboardAttention(), code("SESSION_REVOKED"));

  // Admin tự đổi số của mình: không OTP -> 403; có OTP gửi tới số mới -> thành công
  const admin1User = (await admin1.listAdminUsers({ q: "admin1" })).items[0];
  await assert.rejects(
    () => admin1.requestAdminPhoneChange(admin1User.id, { new_phone: "0988888003", reason: "tự đổi" }),
    code("SELF_ACTION_FORBIDDEN"),
  );
  const otp = await admin1.requestSelfAdminPhoneChangeOtp({ new_phone: "0988888003" });
  const selfUpdated = await admin1.confirmSelfAdminPhoneChange({
    new_phone: "0988888003",
    challenge_id: otp.challenge_id,
    code: otp.dev_otp ?? "333444",
    reason: "Đổi số cá nhân",
  });
  assert.equal(selfUpdated.phone, "*******003");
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
    "SHIFT_VIOLATION",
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

test("Buoc 1 A1, A2 va F mock: ql.khaithac, ql.khachhang, ql.trungtam, admin1", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const ops = await admin("ql.khaithac", opt);
  const care = await admin("ql.khachhang", opt);
  const both = await admin("ql.trungtam", opt);
  const boss = await admin("admin1", opt);
  const mgr = await admin("ql.samco1", opt);

  // F: danh sach nhan vien cua Trung tam chi co CREW, CASHIER (khong co ADMIN, MANAGER, IT)
  for (const client of [ops, care, both]) {
    const users = await client.listAdminUsers();
    assert.ok(users.items.length > 0);
    assert.ok(
      users.items.every((u) => u.roles.some((r) => r.role === "CREW" || r.role === "CASHIER")),
      "Trung tam chi thay CREW/CASHIER",
    );
    assert.equal(
      users.items.some((u) => u.roles.some((r) => r.role === "ADMIN" || r.role === "MANAGER" || r.role === "IT")),
      false,
    );
  }

  // A1: bao cao tach pham vi + xuat Excel
  const std = { from: "2026-12-01", to: "2026-12-31", group_by: "company" as const };
  const dt = { from_date: "2026-12-01", to_date: "2026-12-31" };

  // OPS-only: xem revenue, reconciliation, offline, adherence, offline-sync, phone-only-exits, service-quality; 403 debt, counter-collections, complaints
  for (const k of ["revenue", "reconciliation", "offline"] as const) {
    await ops.getReport(k, std);
    assert.ok((await (await ops.downloadReport(k, std)).text()).startsWith("PK mock"));
    await assert.rejects(() => care.getReport(k, std), code("FORBIDDEN"));
    await assert.rejects(() => care.downloadReport(k, std), code("FORBIDDEN"));
    await both.getReport(k, std);
    await boss.getReport(k, std);
  }
  await ops.getScheduleAdherenceReport(dt);
  await ops.downloadScheduleAdherenceReport(dt);
  await assert.rejects(() => care.getScheduleAdherenceReport(dt), code("FORBIDDEN"));
  await assert.rejects(() => care.downloadScheduleAdherenceReport(dt), code("FORBIDDEN"));
  await ops.getOfflineSyncReport(dt);
  await ops.downloadOfflineSyncReport(dt);
  await assert.rejects(() => care.getOfflineSyncReport(dt), code("FORBIDDEN"));
  await assert.rejects(() => care.downloadOfflineSyncReport(dt), code("FORBIDDEN"));
  await ops.getPhoneOnlyExitReport(dt);
  await assert.rejects(() => care.getPhoneOnlyExitReport(dt), code("FORBIDDEN"));

  const sq = await ops.getServiceQualityReport(dt);
  assert.ok(sq.totals.total_feedback >= 1);
  assert.ok((await (await ops.downloadServiceQualityReport(dt)).text()).startsWith("PK mock"));
  assert.equal(JSON.stringify(sq).includes("Để quên túi vải"), false);
  assert.equal(JSON.stringify(sq).includes("N. An"), false);
  await assert.rejects(() => care.getServiceQualityReport(dt), code("FORBIDDEN"));
  await assert.rejects(() => care.downloadServiceQualityReport(dt), code("FORBIDDEN"));
  await both.getServiceQualityReport(dt);
  await boss.getServiceQualityReport(dt);

  // CARE-only: xem debt, counter-collections, complaints; 403 cho OPS-only
  await care.getReport("debt", std);
  await care.downloadReport("debt", std);
  await assert.rejects(() => ops.getReport("debt", std), code("FORBIDDEN"));
  await assert.rejects(() => ops.downloadReport("debt", std), code("FORBIDDEN"));
  await care.getCounterCollectionsReport(dt);
  await care.downloadCounterCollectionsReport(dt);
  await assert.rejects(() => ops.getCounterCollectionsReport(dt), code("FORBIDDEN"));
  await assert.rejects(() => ops.downloadCounterCollectionsReport(dt), code("FORBIDDEN"));
  const compRep = await care.getComplaintsReport(dt);
  assert.ok(compRep.totals.total >= 1);
  assert.ok((await (await care.downloadComplaintsReport(dt)).text()).startsWith("PK mock"));
  assert.equal(JSON.stringify(compRep).includes("Trần Thị Lan"), false);
  await assert.rejects(() => ops.getComplaintsReport(dt), code("FORBIDDEN"));
  await assert.rejects(() => ops.downloadComplaintsReport(dt), code("FORBIDDEN"));
  await both.getComplaintsReport(dt);
  await boss.getComplaintsReport(dt);

  // Shifts, notify-discrepancy, PUT ops-settings
  await ops.getAdminShiftCounts();
  await ops.listAdminShifts({ status: "DISCREPANCY" });
  await assert.rejects(() => care.getAdminShiftCounts(), code("FORBIDDEN"));
  await assert.rejects(() => care.listAdminShifts({ status: "DISCREPANCY" }), code("FORBIDDEN"));
  await assert.rejects(() => boss.getAdminShiftCounts(), code("FORBIDDEN"));
  await both.getAdminShiftCounts();

  for (const c of [ops, care, both, boss]) {
    await assert.rejects(() => c.notifyAdminShiftDiscrepancy("shift-diff-004", { note: "x" }), code("FORBIDDEN"));
  }
  await mgr.notifyAdminShiftDiscrepancy("shift-diff-004", { note: "x" });

  await ops.updateOpsSettings({ MAX_WORK_HOURS_DAY: "10" });
  await both.updateOpsSettings({ MAX_WORK_HOURS_DAY: "10" });
  await assert.rejects(() => care.updateOpsSettings({ MAX_WORK_HOURS_DAY: "10" }), code("FORBIDDEN"));
  await assert.rejects(() => boss.updateOpsSettings({ MAX_WORK_HOURS_DAY: "10" }), code("FORBIDDEN"));

  // A1: dashboard tach null theo pham vi
  const dOps = await ops.getDashboard();
  assert.equal(dOps.debt, null);
  assert.equal(dOps.open_review_flags, null);
  assert.equal(typeof dOps.revenue, "number");
  assert.equal(typeof dOps.discrepancy_shifts, "number");

  const dCare = await care.getDashboard();
  assert.equal(dCare.revenue, null);
  assert.equal(dCare.revenue_prev_week, null);
  assert.equal(dCare.compare, null);
  assert.equal(dCare.discrepancy_shifts, null);
  assert.ok(dCare.breakdown.every((b) => b.revenue === null));
  assert.ok(dCare.debt !== null);
  assert.equal(typeof dCare.open_review_flags, "number");

  const dBoth = await both.getDashboard();
  assert.equal(typeof dBoth.revenue, "number");
  assert.ok(dBoth.debt !== null);

  // A2: center-attention
  await assert.rejects(() => boss.getCenterAttention(), code("FORBIDDEN"));
  await assert.rejects(() => mgr.getCenterAttention(), code("FORBIDDEN"));
  const aOps = await ops.getCenterAttention();
  assert.ok(aOps.ops !== null && aOps.care === null);
  const aCare = await care.getCenterAttention();
  assert.ok(aCare.ops === null && aCare.care !== null);
  const aBoth = await both.getCenterAttention();
  assert.ok(aBoth.ops !== null && aBoth.care !== null);
  for (const res of [aOps, aCare, aBoth]) {
    const raw = JSON.stringify(res);
    assert.equal(raw.includes("Nguyễn Minh Quân"), false);
    assert.equal(raw.includes("Trần Thị Lan"), false);
    assert.equal(raw.includes("Để quên túi vải"), false);
  }
});

test("B1-B5, C1-C3 va F mock: concessions, ekyc, 2-step lookup, referrals, company-seen, seed du tinh huong", async () => {
  const server = L.createMockServer();
  const opt = { mockServer: server } as any;
  const ops = await admin("ql.khaithac", opt);
  const care = await admin("ql.khachhang", opt);
  const mgr = await admin("ql.samco1", opt);

  // F: concessions & ekyc admin hoat dong cho CENTER_CARE, 403 cho CENTER_OPS
  await assert.rejects(() => ops.listAdminConcessionApplications(), code("FORBIDDEN"));
  await assert.rejects(() => ops.listAdminEkycProfiles(), code("FORBIDDEN"));
  const concs = await care.listAdminConcessionApplications({ status: "SUBMITTED" });
  assert.ok(concs.items.length >= 1);
  const reviewed = await care.reviewAdminConcessionApplication(concs.items[0].id, { decision: "APPROVED" });
  assert.equal(reviewed.status, "APPROVED");

  const ekycs = await care.listAdminEkycProfiles({ status: "PENDING_REVIEW" });
  assert.ok(ekycs.items.length >= 1);
  const approvedEkyc = await care.approveAdminEkyc(ekycs.items[0].user_id);
  assert.equal(approvedEkyc.ekyc_status, "APPROVED");

  // B4: tra cuu 2 buoc co ly do, buoc tim khong tra so du/lich su, lich su chi mo voi COMPLAINT/REVIEW_FLAG
  await assert.rejects(() => (care as any).lookupCenterPassengers("0910000001", ""), code("REASON_REQUIRED"));
  const found = await care.lookupCenterPassengers("0910000001", "CARD");
  assert.ok(found.items.length >= 1);
  assert.equal("wallet" in (found.items[0] as any), false);
  const detCard = await care.getCenterPassengerDetail(found.items[0].user_id, "CARD");
  assert.equal(detCard.history_allowed, false);
  assert.equal(detCard.recent_scans, null);
  const detComp = await care.getCenterPassengerDetail(found.items[0].user_id, "COMPLAINT");
  assert.equal(detComp.history_allowed, true);
  assert.ok(Array.isArray(detComp.recent_scans));

  // B5: chuyen Khai thac chan sdt & Khai thac tra loi duoc, khong lo ten/sdt khach
  await assert.rejects(
    () => care.createOpsReferral("acomp-1", { route_id: "route-150", kind: "FARE", note: "Goi 0901234567" }),
    code("PERSONAL_DATA_NOT_ALLOWED"),
  );
  const refs = await ops.listOpsReferrals();
  assert.ok(refs.items.length >= 1);
  assert.equal(JSON.stringify(refs).includes("091"), false);
  const answered = await ops.answerOpsReferral(refs.items[0].id, "Da kiem tra bac tram tuyen 19.");
  assert.equal(answered.status, "ANSWERED");

  // B1: company-seen an ca vi pham khoi company-attention
  await mgr.markReviewFlagCompanySeen("flag-003");
  const attAfter = await mgr.getCompanyAttention();
  assert.equal(attAfter.items.some((x) => x.kind === "SHIFT_VIOLATION" && x.id.includes("flag-003")), false);

  // F: seed du tinh huong tren center-attention (qua han, gan han, Admin tra lai, don vi tam ngung, hop dong 28 ngay, tuyen bo chuyen, yeu cau bi tu choi)
  const aCare = await care.getCenterAttention();
  const careKinds = new Set(aCare.care!.items.map((i) => i.kind));
  assert.ok(careKinds.has("COMPLAINT_OVERDUE"));
  assert.ok(careKinds.has("COMPLAINT_DUE_SOON"));
  assert.ok(careKinds.has("REFUND_RETURNED"));

  const aOps = await ops.getCenterAttention();
  const opsKinds = new Set(aOps.ops!.items.map((i) => i.kind));
  assert.ok(opsKinds.has("COMPANY_SUSPENDED"));
  assert.ok(opsKinds.has("CONTRACT_EXPIRING"));
  assert.ok(opsKinds.has("ROUTE_MISSED_TRIPS"));
  assert.ok(opsKinds.has("CHANGE_REQUEST_REJECTED"));

  // F: nghi van du 4 loai doi tuong (CARD, DEVICE, USER, SHIFT)
  const flags = await care.listReviewFlags();
  const targets = new Set(flags.items.map((f) => f.target_type));
  assert.deepEqual([...targets].sort(), ["CARD", "DEVICE", "SHIFT", "USER"]);
});
