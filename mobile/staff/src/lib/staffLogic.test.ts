import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type StaffShiftItem, type StaffTicketItem, type StaffTripItem } from "@ticketbus/api-client";
import {
  absenceNotice,
  accountRoleLabel,
  canReopenTicket,
  canWithdrawAbsence,
  classifyError,
  countdownText,
  excludedHandoverRows,
  formatBonusLine,
  formatNextMilestone,
  formatSignedVnd,
  formatStaffError,
  formatVnd,
  PAYROLL_ADJUSTMENT_LABELS,
  isAccountLocked,
  payrollAmountText,
  payrollDetail,
  payrollSummary,
  rangeError,
  roleLabel,
  shiftStatusBadge,
  ticketTimeline,
  todayView,
  withReference,
  toneFor,
  tripRows,
  upcomingDays,
  type PayrollLine,
} from "./staffLogic";

const shift = (id: string, date: string, from: string, to: string, status = "PUBLISHED"): StaffShiftItem => ({
  id,
  work_date: date,
  role: "CREW",
  duty: "DRIVER",
  route_ref: "150",
  route_name: "Tuyến 150",
  vehicle_plate: null,
  counter_location: null,
  start_at: `${date}T${from}:00+07:00`,
  end_at: `${date}T${to}:00+07:00`,
  status,
});

const apiError = (status: number, code: string, detail = "") =>
  new ApiError({ type: "about:blank", title: "x", status, detail, code });

test("vai tro va kieu mau theo ca", () => {
  assert.equal(roleLabel("CASHIER", null), "Thu ngân");
  assert.equal(roleLabel("CREW", "DRIVER"), "Nhân viên xe, tài xế");
  assert.equal(accountRoleLabel(["CREW", "CASHIER"]), "Thu ngân và Nhân viên xe");
  assert.equal(toneFor(["CASHIER"]), "light");
  assert.equal(toneFor(["CREW", "CASHIER"]), "dark");
  assert.equal(toneFor(["CREW", "CASHIER"], "CASHIER"), "light");
});

test("hom nay khong co ca thi khong lay dai ca khac", () => {
  const now = Date.parse("2026-12-22T09:00:00+07:00");
  const view = todayView([shift("t", "2026-12-24", "05:00", "13:00"), shift("y", "2026-12-21", "05:00", "13:00")], now);
  assert.equal(view.today.length, 0);
  assert.equal(view.primary, null);
  assert.equal(view.next?.id, "t");
});

test("hai ca trong ngay deu hien, ca chinh la ca chua ket thuc", () => {
  const now = Date.parse("2026-12-22T13:00:00+07:00");
  const view = todayView(
    [
      shift("chieu", "2026-12-22", "14:00", "18:00"),
      shift("sang", "2026-12-22", "05:00", "09:00"),
      shift("huy", "2026-12-22", "19:00", "20:00", "CANCELLED"),
    ],
    now,
  );
  assert.deepEqual(view.today.map((s) => s.id), ["sang", "chieu"]);
  assert.equal(view.primary?.id, "chieu");
  assert.deepEqual(view.inactiveToday.map((s) => s.id), ["huy"]);
  assert.equal(countdownText(view.primary!, now), "Bắt đầu sau 1 giờ");
});

test("ngay chua tai duoc thi khong ghi Nghi", () => {
  const now = Date.parse("2026-12-26T09:00:00+07:00");
  const days = upcomingDays([], ["2026-12-21"], now);
  assert.deepEqual(days.map((d) => [d.date, d.shifts]), [
    ["2026-12-27", []],
    ["2026-12-28", null],
  ]);
});

test("nhan trang thai ca bang tieng Viet", () => {
  const now = Date.parse("2026-12-22T06:00:00+07:00");
  const at = (status: string) => shiftStatusBadge(shift("a", "2026-12-22", "05:00", "13:00", status), now).label;
  assert.deepEqual(
    ["DRAFT", "PUBLISHED", "OPEN", "DONE", "NEEDS_REPLACEMENT", "CANCELLED"].map(at),
    ["Chưa công bố", "Đã phân ca", "Đang trong ca", "Đã xong", "Cần người thay", "Đã hủy"],
  );
});

test("phan biet mat mang, het phien, loi server", () => {
  assert.equal(classifyError(apiError(0, "NETWORK_ERROR")), "offline");
  assert.equal(classifyError(apiError(0, "TIMEOUT_ERROR")), "offline");
  assert.equal(classifyError(apiError(401, "SESSION_REVOKED")), "session");
  assert.equal(classifyError(apiError(403, "COMPANY_SUSPENDED")), "forbidden");
  assert.equal(classifyError(apiError(500, "HTTP_ERROR")), "server");
  assert.equal(formatStaffError(apiError(0, "NETWORK_ERROR", "Network request failed")), "Mất kết nối mạng.");
  assert.match(formatStaffError(apiError(500, "HTTP_ERROR", "HTTP 500")), /Máy chủ đang lỗi/);
  assert.match(formatStaffError(apiError(409, "REOPEN_WINDOW_EXPIRED")), /24 giờ/);
});

test("chuyen: cho xac nhan, tre, khong chay, cho dong bo", () => {
  const trip = (id: string, at: string, extra: Partial<StaffTripItem>): StaffTripItem => ({
    trip_id: id,
    assignment_id: "a",
    work_date: "2026-12-22",
    route_ref: "150",
    vehicle_plate: "x",
    direction: "OUT",
    started_at: `2026-12-22T${at}:00+07:00`,
    ended_at: `2026-12-22T23:00:00+07:00`,
    auto_closed: false,
    planned_departure: null,
    punctuality: null,
    late_minutes: null,
    ...extra,
  });
  const rows = tripRows(
    [
      trip("2", "07:00", { punctuality: "LATE", late_minutes: 6 }),
      trip("3", "08:00", { auto_closed: true }),
      trip("4", "09:00", { ended_at: null }),
    ],
    [
      { assignment_id: "a", work_date: "2026-12-22", planned_departure: "05:40", direction: "OUT", status: "MISSED" },
      { assignment_id: "a", work_date: "2026-12-22", planned_departure: "10:00", direction: "BACK", status: "PENDING_SYNC" },
      { assignment_id: "b", work_date: "2026-12-22", planned_departure: "11:00", direction: "BACK", status: "MISSED" },
    ],
    "a",
  );
  assert.deepEqual(
    rows.map((r) => r.badge?.label),
    ["Không chạy", "Trễ 6 phút", "Chờ xác nhận", "Đang chạy", "Đang chờ đồng bộ"],
  );
});

const line = (extra: Partial<PayrollLine>): PayrollLine => ({
  assignment_id: "a",
  work_date: "2026-12-21",
  role: "CREW",
  duty: "ATTENDANT",
  unit: "TRIP",
  rate: 45000,
  trips_count: 6,
  hours: 8,
  amount: 270000,
  sync_pending: false,
  planned_trips_count: 6,
  route_ref: "150",
  counter_location: null,
  start_at: "2026-12-21T05:30:00+07:00",
  end_at: "2026-12-21T13:30:00+07:00",
  opened_at: null,
  closed_at: null,
  ...extra,
});

test("luong: tom tat va dong cho dong bo chi trinh bay so cua server", () => {
  assert.equal(formatVnd(5310000), "5.310.000đ");
  assert.equal(payrollSummary([line({}), line({ trips_count: 5 })]), "2 ca, 11 chuyến, 45.000đ mỗi chuyến");
  assert.equal(
    payrollSummary([line({}), line({ role: "CASHIER", unit: "HOUR", rate: 32000 })]),
    "1 ca quầy, 1 ca trên xe",
  );
  assert.equal(payrollDetail(line({ trips_count: 5 }), false).text, "5 trên 6 chuyến");
  assert.equal(payrollDetail(line({ role: "CASHIER", unit: "HOUR" }), true).text, "Thu ngân, 8 giờ");
  const pending = line({ sync_pending: true, trips_count: 0, amount: 0 });
  assert.equal(payrollDetail(pending, false).text, "Đang chờ đồng bộ");
  assert.equal(payrollAmountText(pending), "Chưa có");
  assert.equal(payrollAmountText(line({ rate: 0, amount: 0 })), "Chưa có");
});

test("don nghi: khoang ngay sai bao ngay, gap va bi chan hien dung", () => {
  assert.match(rangeError("2026-12-30", "2026-12-29")!, /Ngày kết thúc/);
  assert.match(rangeError("30/12/2026", "2026-12-30")!, /định dạng/);
  assert.equal(rangeError("2026-12-30", "2026-12-30"), null);
  const base = {
    from_date: "2026-12-23",
    to_date: "2026-12-23",
    affected_shifts: [shift("a", "2026-12-23", "05:30", "13:30")],
    urgent: false,
    notice_hours: 24,
    hours_until_first_shift: 20,
    blocked_code: null,
    blocked_message: null,
  };
  assert.equal(absenceNotice(base).title, "1 ca bị ảnh hưởng");
  assert.match(absenceNotice(base).message, /23\/12, 05:30 đến 13:30, tuyến 150/);
  assert.equal(absenceNotice({ ...base, urgent: true }).title, "Gấp: ca bắt đầu sau 20 giờ");
  assert.equal(absenceNotice({ ...base, blocked_code: "NOTICE_TOO_SHORT" }).tone, "chan");
  assert.equal(canWithdrawAbsence("PENDING"), true);
  assert.equal(canWithdrawAbsence("EXPIRED"), false);
});

test("yeu cau ho tro: mo lai trong 24 gio va tien do", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  assert.equal(canReopenTicket({ status: "RESOLVED", resolved_at: "2026-12-22T15:00:00Z" }, now), true);
  assert.equal(canReopenTicket({ status: "RESOLVED", resolved_at: "2026-12-21T15:00:00Z" }, now), false);
  assert.equal(canReopenTicket({ status: "OPEN", resolved_at: null }, now), false);
  const ticket: StaffTicketItem = {
    id: "1",
    kind: "NETWORK",
    description: "d",
    during_shift: false,
    status: "IN_PROGRESS",
    resolution: null,
    device_id: null,
    device_name: null,
    handled_by_name: "IT",
    created_at: "2026-12-22T06:12:00+07:00",
    resolved_at: null,
  };
  assert.deepEqual(ticketTimeline(ticket).map((s) => s.state), ["done", "done", "current", "todo"]);
});

test("ca da ket som khong con ghi dang trong ca", () => {
  const now = Date.parse("2026-12-24T03:00:00Z");
  const shift = { start_at: "2026-12-24T01:00:00Z", end_at: "2026-12-24T09:00:00Z" };
  assert.equal(countdownText({ ...shift, status: "OPEN" }, now), "Đang trong ca, còn 6 giờ");
  assert.equal(countdownText({ ...shift, status: "DONE" }, now), "Đã kết ca");
});

test("chỉ mã khóa tài khoản mới đăng xuất, 403 thường thì không", () => {
  const err = (status: number, code: string) => new ApiError({ type: "about:blank", title: "", status, detail: "", code });
  assert.equal(isAccountLocked(err(401, "ACCOUNT_NOT_ACTIVE")), true);
  assert.equal(isAccountLocked(err(403, "FORBIDDEN")), false);
  assert.equal(isAccountLocked(new Error("x")), false);
});

test("ghép mã tham chiếu và báo phần vượt giới hạn", () => {
  assert.deepEqual(withReference(" ốm ", "Mã giấy khám", "GK1", 500), { value: "ốm\n[Mã giấy khám: GK1]", over: 0 });
  assert.equal(withReference("a".repeat(500), "Mã lỗi", "E1", 500).over, 13);
  assert.equal(withReference("abc", "Mã lỗi", " ", 500).value, "abc");
});

test("lương: định dạng thưởng theo mốc và khoản riêng đã duyệt", () => {
  assert.equal(
    formatBonusLine({ metric: "TRIPS", threshold: 200, unit_amount: 4000, achieved_value: 210 }),
    "Đạt mốc 200 chuyến (210 × 4.000đ)",
  );
  assert.equal(
    formatBonusLine({ metric: "DAYS", threshold: 22, unit_amount: 400000, achieved_value: 24 }),
    "Đạt mốc 22 ngày công (24 ngày)",
  );
  assert.equal(
    formatNextMilestone({ metric: "TRIPS", threshold: 200, remaining: 8 }),
    "Còn 8 chuyến nữa đạt mốc 200",
  );
  assert.equal(formatSignedVnd(300000), "+300.000đ");
  assert.equal(formatSignedVnd(-100000), "-100.000đ");
  assert.equal(PAYROLL_ADJUSTMENT_LABELS.ALLOWANCE, "Phụ cấp");
});

test("chuyến đổi người giữa chừng và chuyến không tính công (BUG-076)", () => {
  const handoverTrip: StaffTripItem = {
    trip_id: "t-ho",
    assignment_id: "a1",
    work_date: "2026-12-22",
    route_ref: "150",
    vehicle_plate: "51B-12345",
    direction: "OUT",
    started_at: "2026-12-22T11:50:00+07:00",
    ended_at: "2026-12-22T12:30:00+07:00",
    auto_closed: false,
    planned_departure: "11:50",
    punctuality: "ON_TIME",
    late_minutes: null,
    handover_mid_trip: true,
    credit_rule: "DEPARTURE_SHIFT",
  };
  const rows = tripRows([handoverTrip], [], "a1");
  assert.equal(rows[0].handoverMidTrip, true);
  assert.match(rows[0].note ?? "", /Đổi người giữa chừng/);

  const excluded = excludedHandoverRows(
    [
      {
        trip_id: "t-ex",
        assignment_id: "a2",
        work_date: "2026-12-22",
        route_ref: "150",
        vehicle_plate: "51B-12345",
        direction: "BACK",
        started_at: "2026-12-22T11:50:00+07:00",
        ended_at: "2026-12-22T12:30:00+07:00",
        reason: "STARTED_BEFORE_SHIFT",
      },
    ],
    "a2",
  );
  assert.equal(excluded.length, 1);
  assert.equal(excluded[0].badge?.label, "Không tính công");
  assert.match(excluded[0].note ?? "", /Xuất bến trước giờ ca/);

  const detail = payrollDetail(
    {
      assignment_id: "a1",
      work_date: "2026-12-22",
      role: "CREW",
      duty: "DRIVER",
      unit: "TRIP",
      rate: 50000,
      trips_count: 3,
      hours: 6,
      amount: 150000,
      sync_pending: false,
      planned_trips_count: 3,
      handover_trips_count: 1,
      route_ref: "150",
      counter_location: null,
      start_at: "2026-12-22T06:00:00+07:00",
      end_at: "2026-12-22T12:00:00+07:00",
      opened_at: null,
      closed_at: null,
    },
    false,
  );
  assert.match(detail.text, /1 chuyến đổi người/);
});
