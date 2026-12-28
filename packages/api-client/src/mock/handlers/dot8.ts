import type {
  CompanyDetailBe10,
  CompanySummaryBe10,
  DispatchShiftItem,
  PayAdjustmentItem,
  PayAdjustmentKind,
  PayBonusApplied,
  PayBonusRuleItem,
  PayNextMilestone,
  PayRateItem,
  ShiftPlannedTripItem,
  StaffAbsenceItem,
  SupportTicketItem,
  TimetableItem,
  VehicleItem,
} from "../../types/dot8";
import { created, fail, iso, notFound, Reply, requireValidPhone, str, vnAt, vnDay, type Auth, type Endpoint } from "../core";
import { appendUnitAudit, maskPhone, type MockState, type MockUser } from "../state";
import { saveMockAttachments } from "./qaAttachment";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const mockTimetables: TimetableItem[] = [
  {
    id: "tt-150-wd-out",
    route_id: "route-150",
    route_ref: "150",
    route_name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn",
    direction: "OUT",
    day_type: "WEEKDAY",
    mode: "HEADWAY",
    headway_rules: { first_time: "05:30", last_time: "20:30", headway_min: 15, duration_min: 55 },
    valid_from: "2026-01-01",
    valid_to: null,
    trips_count: 61,
  },
];

interface MockDispatchShift extends DispatchShiftItem {
  work_date: string;
}

const ROUTE_150 = { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn" };
const ROUTE_008 = { id: "route-008", ref: "08", name: "Bến xe Quận 8 – Đại học Quốc gia" };
const ROUTE_019 = { id: "route-019", ref: "19", name: "Bến xe Sài Gòn – Đại học Quốc gia" };

const todayDate = () => vnDay();

const mockDispatch: MockDispatchShift[] = [
  {
    id: "disp-1",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-crew1",
    user_name: "Nguyễn Minh Quân",
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_150,
    vehicle_plate: "51B-15001",
    counter_location: null,
    start_at: vnAt(0, "05:30"),
    end_at: vnAt(0, "13:30"),
    status: "OPEN",
    shift_id: "shift-open-002",
    shift_status: "OPEN",
    planned_trips: 6,
    actual_trips: 4,
    has_approved_absence: false,
  },
  {
    id: "disp-2",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-crew2",
    user_name: "Trần Văn Bình",
    role: "CREW",
    duty: "DRIVER",
    pos_holder: false,
    route: ROUTE_150,
    vehicle_plate: "51B-15001",
    counter_location: null,
    start_at: vnAt(0, "05:30"),
    end_at: vnAt(0, "13:30"),
    status: "OPEN",
    shift_id: "shift-open-002b",
    shift_status: "OPEN",
    planned_trips: 6,
    actual_trips: 4,
    has_approved_absence: false,
  },
  {
    id: "disp-3",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-crew2",
    user_name: "Trần Văn Bình",
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_150,
    vehicle_plate: "51B-15001",
    counter_location: null,
    start_at: vnAt(0, "13:45"),
    end_at: vnAt(0, "20:30"),
    status: "PUBLISHED",
    shift_id: null,
    shift_status: null,
    planned_trips: 3,
    actual_trips: 0,
    has_approved_absence: false,
  },
  {
    id: "disp-4",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-crew1",
    user_name: "Nguyễn Minh Quân",
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_008,
    vehicle_plate: "51B-15002",
    counter_location: null,
    start_at: vnAt(0, "08:20"),
    end_at: vnAt(0, "16:20"),
    status: "NEEDS_REPLACEMENT",
    shift_id: null,
    shift_status: null,
    planned_trips: 4,
    actual_trips: 0,
    has_approved_absence: false,
  },
  {
    id: "disp-5",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: null,
    user_name: null,
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_150,
    vehicle_plate: "51B-15002",
    counter_location: null,
    start_at: vnAt(0, "16:30"),
    end_at: vnAt(0, "21:30"),
    status: "DRAFT",
    shift_id: null,
    shift_status: null,
    planned_trips: 2,
    actual_trips: 0,
    has_approved_absence: false,
  },
  {
    id: "disp-6",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-crew2",
    user_name: "Trần Văn Bình",
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_008,
    vehicle_plate: "51B-00102",
    counter_location: null,
    start_at: vnAt(0, "05:00"),
    end_at: vnAt(0, "08:00"),
    status: "DONE",
    shift_id: "shift-ok-003",
    shift_status: "RECONCILED",
    planned_trips: 3,
    actual_trips: 3,
    has_approved_absence: false,
  },
  {
    id: "disp-7",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-cashier1",
    user_name: "Lê Thu Hà",
    role: "CASHIER",
    duty: null,
    pos_holder: false,
    route: null,
    vehicle_plate: null,
    counter_location: "Quầy bến A",
    start_at: vnAt(0, "06:00"),
    end_at: vnAt(0, "14:00"),
    status: "OPEN",
    shift_id: "shift-counter-1",
    shift_status: "OPEN",
    planned_trips: 0,
    actual_trips: 0,
    has_approved_absence: false,
  },
  {
    id: "disp-8",
    company_id: "comp-samco",
    work_date: todayDate(),
    user_id: "user-samco-crew1",
    user_name: "Nguyễn Minh Quân",
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_150,
    vehicle_plate: "51B-15002",
    counter_location: null,
    start_at: vnAt(0, "21:30"),
    end_at: vnAt(1, "01:30"),
    status: "PUBLISHED",
    shift_id: null,
    shift_status: null,
    planned_trips: 2,
    actual_trips: 0,
    has_approved_absence: false,
  },
  {
    id: "disp-htx-1",
    company_id: "comp-htx",
    work_date: todayDate(),
    user_id: "user-htx-crew1",
    user_name: "Phạm Đức Anh",
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: ROUTE_019,
    vehicle_plate: "51B-678.90",
    counter_location: null,
    start_at: vnAt(0, "05:30"),
    end_at: vnAt(0, "13:30"),
    status: "OPEN",
    shift_id: "shift-htx-open",
    shift_status: "OPEN",
    planned_trips: 5,
    actual_trips: 2,
    has_approved_absence: false,
  },
];

const mockShiftTrips = new Map<string, ShiftPlannedTripItem[]>([
  [
    "disp-3",
    [
      { id: "spt-3-1", direction: "OUT", departure_time: "13:45", arrival_time: "14:40" },
      { id: "spt-3-2", direction: "BACK", departure_time: "15:00", arrival_time: "15:55" },
      { id: "spt-3-3", direction: "OUT", departure_time: "16:15", arrival_time: "17:10" },
    ],
  ],
  [
    "disp-4",
    [
      { id: "spt-4-1", direction: "OUT", departure_time: "08:20", arrival_time: "09:50" },
      { id: "spt-4-2", direction: "BACK", departure_time: "10:10", arrival_time: "11:40" },
      { id: "spt-4-3", direction: "OUT", departure_time: "12:30", arrival_time: "14:00" },
      { id: "spt-4-4", direction: "BACK", departure_time: "14:30", arrival_time: "16:00" },
    ],
  ],
  [
    "disp-5",
    [
      { id: "spt-5-1", direction: "OUT", departure_time: "17:30", arrival_time: "18:25" },
      { id: "spt-5-2", direction: "BACK", departure_time: "19:00", arrival_time: "19:55" },
    ],
  ],
  [
    "disp-8",
    [
      { id: "spt-8-1", direction: "OUT", departure_time: "21:30", arrival_time: "22:25" },
      { id: "spt-8-2", direction: "BACK", departure_time: "23:00", arrival_time: "23:55" },
    ],
  ],
]);

const mockAbsences: StaffAbsenceItem[] = [
  {
    id: "abs-1",
    user_id: "user-samco-crew2",
    user_name: "Trần Văn Bình",
    company_id: "comp-samco",
    from_date: vnDay(0),
    to_date: vnDay(1),
    kind: "SICK",
    reason: "Sốt cao, xin nghỉ 2 ngày",
    urgent: true,
    status: "PENDING",
    reject_reason: null,
    reviewed_by_name: null,
    created_at: iso(),
    reviewed_at: null,
  },
  {
    id: "abs-2",
    user_id: "user-samco-crew1",
    user_name: "Nguyễn Minh Quân",
    company_id: "comp-samco",
    from_date: vnDay(3),
    to_date: vnDay(4),
    kind: "ANNUAL",
    reason: "Nghỉ phép năm về quê",
    urgent: false,
    status: "PENDING",
    reject_reason: null,
    reviewed_by_name: null,
    created_at: iso(),
    reviewed_at: null,
  },
  {
    id: "abs-3",
    user_id: "user-samco-cashier1",
    user_name: "Lê Thu Hà",
    company_id: "comp-samco",
    from_date: vnDay(5),
    to_date: vnDay(5),
    kind: "PERSONAL",
    reason: "Giải quyết việc gia đình",
    urgent: false,
    status: "APPROVED",
    reject_reason: null,
    reviewed_by_name: "Quản lý SaigonBus 1",
    created_at: vnAt(-1, "10:00"),
    reviewed_at: vnAt(-1, "11:00"),
  },
];

/** Người thay được: cùng vai trò, đang làm, không nghỉ, không trùng giờ. */
function replacementsFor(users: MockUser[], row: MockDispatchShift) {
  const start = Date.parse(row.start_at);
  const end = Date.parse(row.end_at);
  return users
    .filter(
      (u) =>
        u.company_id === row.company_id &&
        u.status === "ACTIVE" &&
        u.id !== row.user_id &&
        u.roles.some((r) => r.role === row.role) &&
        !mockAbsences.some(
          (x) => x.user_id === u.id && x.status === "APPROVED" && x.from_date <= row.work_date && x.to_date >= row.work_date,
        ) &&
        !mockDispatch.some(
          (d) =>
            d.id !== row.id &&
            d.user_id === u.id &&
            d.status !== "CANCELLED" &&
            d.status !== "NEEDS_REPLACEMENT" &&
            Date.parse(d.start_at) < end &&
            start < Date.parse(d.end_at),
        ),
    )
    .map((u) => ({ id: u.id, full_name: u.full_name ?? u.username ?? "", username: u.username ?? "" }));
}

export function getMockDispatchForDate(companyId: string | null, date: string): DispatchShiftItem[] {
  return mockDispatch
    .filter((d) => (!companyId || d.company_id === companyId) && d.work_date === date)
    .map(({ work_date, ...rest }) => ({
      ...rest,
      has_approved_absence: Boolean(
        rest.user_id &&
          mockAbsences.some(
            (a) =>
              a.user_id === rest.user_id &&
              a.status === "APPROVED" &&
              a.from_date <= work_date &&
              a.to_date >= work_date,
          ),
      ),
    }));
}

export function getMockPendingAbsences(companyId: string | null): StaffAbsenceItem[] {
  return mockAbsences.filter((a) => a.status === "PENDING" && (!companyId || a.company_id === companyId));
}

const mockPayRates: PayRateItem[] = [
  { id: "pr-1", company_id: "comp-samco", duty: "DRIVER", unit: "TRIP", rate: 80000, valid_from: "2026-01-01", valid_to: null },
  { id: "pr-2", company_id: "comp-samco", duty: "ATTENDANT", unit: "TRIP", rate: 55000, valid_from: "2026-01-01", valid_to: null },
  { id: "pr-3", company_id: "comp-samco", duty: "CASHIER", unit: "HOUR", rate: 45000, valid_from: "2026-01-01", valid_to: null },
  { id: "pr-4", company_id: "comp-samco", duty: "ATTENDANT", unit: "TRIP", rate: 50000, valid_from: "2025-01-01", valid_to: "2025-12-31" },
];

const mockBonusRules: PayBonusRuleItem[] = [
  {
    id: "pbr-1",
    company_id: "comp-samco",
    duty: "ATTENDANT",
    metric: "TRIPS",
    threshold: 200,
    amount: 4000,
    valid_from: "2026-01-01",
    valid_to: null,
    created_by: "user-samco-mgr1",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "pbr-2",
    company_id: "comp-samco",
    duty: "DRIVER",
    metric: "TRIPS",
    threshold: 180,
    amount: 5000,
    valid_from: "2026-01-01",
    valid_to: null,
    created_by: "user-samco-mgr1",
    created_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "pbr-3",
    company_id: "comp-samco",
    duty: "CASHIER",
    metric: "DAYS",
    threshold: 22,
    amount: 400000,
    valid_from: "2026-01-01",
    valid_to: null,
    created_by: "user-samco-mgr1",
    created_at: "2026-01-01T00:00:00Z",
  },
];

const currentMonthStr = () => vnDay().slice(0, 7);

const mockPayAdjustments: PayAdjustmentItem[] = [
  {
    id: "padj-1",
    company_id: "comp-samco",
    user_id: "user-samco-crew1",
    user_name: "Nguyễn Minh Quân",
    month: currentMonthStr(),
    kind: "ALLOWANCE",
    amount: 300000,
    reason: "Phụ cấp trực lễ tuyến 150",
    corrects_id: null,
    status: "APPROVED",
    created_by: "user-samco-mgr2",
    created_by_name: "Quản lý SaigonBus 2",
    created_at: iso(),
    reviewed_by: "user-samco-mgr1",
    reviewed_by_name: "Quản lý SaigonBus 1",
    reviewed_at: iso(),
    review_note: null,
    voided_by: null,
    voided_by_name: null,
    voided_at: null,
    void_reason: null,
  },
  {
    id: "padj-2",
    company_id: "comp-samco",
    user_id: "user-samco-crew2",
    user_name: "Trần Văn Bình",
    month: currentMonthStr(),
    kind: "BONUS",
    amount: 250000,
    reason: "Hỗ trợ chạy tăng cường giờ cao điểm",
    corrects_id: null,
    status: "PENDING",
    created_by: "user-samco-mgr2",
    created_by_name: "Quản lý SaigonBus 2",
    created_at: iso(),
    reviewed_by: null,
    reviewed_by_name: null,
    reviewed_at: null,
    review_note: null,
    voided_by: null,
    voided_by_name: null,
    voided_at: null,
    void_reason: null,
  },
];

export function countMockPendingPayAdjustments(companyId: string | null, viewerId: string): number {
  return mockPayAdjustments.filter(
    (a) => a.status === "PENDING" && a.company_id === companyId && a.created_by !== viewerId,
  ).length;
}

export function getMockPendingPayAdjustments(companyId: string | null): PayAdjustmentItem[] {
  return mockPayAdjustments.filter((a) => a.status === "PENDING" && a.company_id === companyId);
}

/** Cùng quy tắc với server: IT, người gửi; Quản lý đơn vị khi yêu cầu đang chờ quản lý. */
function isTicketParty(t: SupportTicketItem, auth: Auth): boolean {
  return auth.has("IT") || t.user_id === auth.user.id || (t.status === "WAITING_MANAGER" && auth.has("MANAGER:COMPANY"));
}

function serializeSupportTicket(state: MockState, t: SupportTicketItem, includeItDetails: boolean, auth?: Auth): SupportTicketItem {
  const user = state.users.find((u) => u.id === t.user_id);
  const linkedDevice = t.device_id ? state.devices.find((d) => d.id === t.device_id) : null;
  const base: SupportTicketItem = {
    ...t,
    user_name: user?.full_name ?? t.user_name,
    device_name: linkedDevice?.name ?? t.device_name,
    ...(auth ? { can_message: t.status !== "RESOLVED" && isTicketParty(t, auth) } : {}),
    pending_phone:
      t.status === "WAITING_MANAGER" && user?.pending_phone
        ? maskPhone(user.pending_phone.phone)
        : t.status === "WAITING_MANAGER"
          ? t.pending_phone ?? null
          : null,
  };
  if (!includeItDetails) return base;
  const isStaffUser =
    user &&
    user.roles.some((r) => r.role === "CREW" || r.role === "CASHIER") &&
    !user.roles.some((r) => ["MANAGER", "IT", "ADMIN"].includes(r.role));
  const related = state.devices
    .filter(
      (d) =>
        d.company_id === t.company_id &&
        ["POS", "EXIT_READER", "COUNTER"].includes(d.kind) &&
        (d.id === t.device_id || (user?.full_name && d.last_user_name === user.full_name)),
    )
    .sort((a, b) => Number(b.id === t.device_id) - Number(a.id === t.device_id))
    .slice(0, 10)
    .map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind as "POS" | "EXIT_READER" | "COUNTER",
      status: d.status,
      pairing_code: d.status === "PENDING" ? d.pairing_code : null,
    }));
  return {
    ...base,
    requester:
      isStaffUser && user
        ? {
            user_id: user.id,
            roles: user.roles.filter((r) => r.role !== "PASSENGER").map((r) => r.role),
            phone_masked: maskPhone(user.phone),
            status: user.status === "DELETED" ? "LOCKED" : user.status,
            last_login_at: user.last_login_at,
            last_login_device: user.last_login_device,
          }
        : null,
    related_devices: related,
  };
}

export const mockVehicles: VehicleItem[] = [
  {
    id: "veh-1",
    company_id: "comp-samco",
    plate: "51B-15001",
    seats: 45,
    badge_no: "PH-51B15001",
    badge_expires_on: "2028-12-31",
    badge_expired: false,
    status: "ACTIVE",
    has_exit_reader: true,
  },
  {
    id: "veh-3",
    company_id: "comp-samco",
    plate: "51B-15002",
    seats: 45,
    badge_no: "PH-51B15002",
    badge_expires_on: "2028-12-31",
    badge_expired: false,
    status: "ACTIVE",
    has_exit_reader: true,
  },
  {
    id: "veh-2",
    company_id: "comp-samco",
    plate: "51B-00102",
    seats: 45,
    badge_no: "PH-51B00102",
    badge_expires_on: "2026-01-15",
    badge_expired: true,
    status: "ACTIVE",
    has_exit_reader: false,
  },
];

const mockCompaniesBe10: CompanyDetailBe10[] = [
  {
    id: "comp-samco",
    name: "CTCP Xe khách Sài Gòn (SaigonBus)",
    business_code: "0300481551",
    address: "262 Trần Hưng Đạo, Q.1, TP.HCM",
    legal_representative: "Nguyễn Văn A",
    license_no: "GP-001/2025/SGTVT",
    license_issued_at: "2025-01-01",
    license_issuer: "Sở GTVT TP.HCM",
    license_document_url: "samco-license.pdf",
    status: "ACTIVE",
    status_reason: null,
    vehicle_count: 2,
    readiness: {
      ready: true,
      missing: [],
      contract_started: true,
      managers_logged_in: 2,
      it_logged_in: 1,
      active_vehicles: 2,
    },
    contracts: [
      {
        id: "cc-1",
        company_id: "comp-samco",
        contract_no: "HD-2026/01-SGB",
        award_type: "TENDER",
        decision_no: "QĐ-01/2026/UBND",
        starts_on: "2026-01-01",
        ends_on: "2028-12-31",
        document_url: null,
        routes: [
          { route_id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn", valid_from: "2026-01-01", valid_to: "2028-12-31" },
          { route_id: "route-008", ref: "08", name: "Bến xe Quận 8 – Đại học Quốc gia", valid_from: "2026-01-01", valid_to: "2028-12-31" },
        ],
      },
      {
        id: "cc-exp-28",
        company_id: "comp-samco",
        contract_no: "HD-2026/09-SGB-EXP",
        award_type: "ORDER",
        decision_no: "QĐ-09/2026/UBND",
        starts_on: "2026-01-01",
        ends_on: vnDay(28),
        document_url: null,
        routes: [],
      },
    ],
  },
  {
    id: "comp-htx",
    name: "CTCP Xe khách Phương Trang (FUTA Bus Lines)",
    business_code: "0301234567",
    address: "19 Xa lộ Hà Nội, TP. Thủ Đức, TP.HCM",
    legal_representative: "Lê Văn C",
    license_no: "GP-005/2025/SGTVT",
    license_issued_at: "2025-03-15",
    license_issuer: "Sở GTVT TP.HCM",
    license_document_url: "htx-license.pdf",
    status: "ACTIVE",
    status_reason: null,
    vehicle_count: 2,
    readiness: {
      ready: true,
      missing: [],
      contract_started: true,
      managers_logged_in: 2,
      it_logged_in: 1,
      active_vehicles: 2,
    },
    contracts: [
      {
        id: "cc-2",
        company_id: "comp-htx",
        contract_no: "HD-2026/02-HTX",
        award_type: "ORDER",
        decision_no: "QĐ-02/2026/UBND",
        starts_on: "2026-01-01",
        ends_on: "2027-12-31",
        document_url: null,
        routes: [
          { route_id: "route-019", ref: "19", name: "Bến xe Sài Gòn – Đại học Quốc gia", valid_from: "2026-01-01", valid_to: "2027-12-31" },
          { route_id: "route-053", ref: "53", name: "Lê Hồng Phong – Đại học Quốc gia", valid_from: "2026-01-01", valid_to: "2027-12-31" },
        ],
      },
    ],
  },
  {
    id: "comp-pending",
    name: "HTX Vận tải Số 19 Mới",
    business_code: "0319998888",
    address: "12 Phạm Văn Đồng, Thủ Đức",
    legal_representative: "Trần Thị B",
    license_no: "GP-019/2026/SGTVT",
    license_issued_at: "2026-06-01",
    license_issuer: "Sở GTVT TP.HCM",
    license_document_url: "htx19-license.pdf",
    status: "PENDING",
    status_reason: null,
    vehicle_count: 0,
    readiness: {
      ready: false,
      missing: ["Chưa đủ 2 Quản lý đơn vị đã đăng nhập (1/2)", "Chưa có xe hoạt động còn hạn phù hiệu"],
      contract_started: true,
      managers_logged_in: 1,
      it_logged_in: 1,
      active_vehicles: 0,
    },
    contracts: [],
  },
  {
    id: "comp-susp",
    name: "HTX Vận tải Bến Thành",
    business_code: "0318887777",
    address: "45 Lê Lợi, Q.1, TP.HCM",
    legal_representative: "Phạm Văn D",
    license_no: "GP-022/2025/SGTVT",
    license_issued_at: "2025-04-01",
    license_issuer: "Sở GTVT TP.HCM",
    license_document_url: "company_licenses/benthanh.png",
    status: "SUSPENDED",
    status_reason: "Tạm ngừng để khắc phục điều kiện an toàn vận hành",
    vehicle_count: 1,
    readiness: {
      ready: false,
      missing: [],
      contract_started: true,
      managers_logged_in: 1,
      it_logged_in: 1,
      active_vehicles: 1,
    },
    contracts: [],
  },
];

const OPS_SETTING_RANGES: Record<string, [number, number]> = {
  MAX_WORK_HOURS_DAY: [1, 24],
  MAX_WORK_HOURS_WEEK: [1, 168],
  MIN_REST_HOURS: [0, 24],
  MAX_DRIVING_CONTINUOUS_HOURS: [1, 12],
  LEAVE_NOTICE_HOURS: [0, 168],
  TRIP_MATCH_MINUTES: [5, 180],
};

let mockOpsSettings: Record<string, string> = {
  MAX_WORK_HOURS_DAY: "10",
  MAX_WORK_HOURS_WEEK: "48",
  MIN_REST_HOURS: "12",
  MAX_DRIVING_CONTINUOUS_HOURS: "4",
  LEAVE_NOTICE_HOURS: "24",
  TRIP_MATCH_MINUTES: "30",
};

const CONTINUOUS_DRIVING_BREAK_MINUTES = 15;

export function getMockOpsSettings(): Record<string, string> {
  return { ...mockOpsSettings };
}

function mockOpsInt(key: string, fallback: number): number {
  const n = Number(mockOpsSettings[key]);
  return Number.isInteger(n) ? n : fallback;
}

function vnDateOfMs(ms: number): string {
  return new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
}

function weekBoundsIso(dateIso: string): [string, string] {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const wd = (dt.getUTCDay() + 6) % 7; // Thứ Hai = 0, Chủ nhật = 6
  const mon = new Date(Date.UTC(y, m - 1, d - wd));
  const sun = new Date(Date.UTC(y, m - 1, d - wd + 6));
  return [mon.toISOString().slice(0, 10), sun.toISOString().slice(0, 10)];
}

function maxContinuousDrivingHours(trips: Array<{ startMs: number; endMs: number }>): number {
  if (trips.length === 0) return 0;
  const ordered = [...trips].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const breakMs = CONTINUOUS_DRIVING_BREAK_MINUTES * 60_000;
  let curSum = ordered[0].endMs - ordered[0].startMs;
  let curEnd = ordered[0].endMs;
  let best = curSum;
  for (let i = 1; i < ordered.length; i += 1) {
    const t = ordered[i];
    const dur = t.endMs - t.startMs;
    if (t.startMs - curEnd < breakMs) {
      curSum += dur;
      if (t.endMs > curEnd) curEnd = t.endMs;
    } else {
      curSum = dur;
      curEnd = t.endMs;
    }
    if (curSum > best) best = curSum;
  }
  return best / 3600_000;
}

function plannedTripIntervals(workDate: string, trips: ShiftPlannedTripItem[]): Array<{ startMs: number; endMs: number }> {
  return trips.map((t) => {
    const startMs = Date.parse(`${workDate}T${t.departure_time}:00+07:00`);
    let endMs = Date.parse(`${workDate}T${t.arrival_time}:00+07:00`);
    if (endMs <= startMs) endMs += 86400_000;
    return { startMs, endMs };
  });
}

export function checkMockShiftSoftConstraints(opts: {
  startMs: number;
  endMs: number;
  duty?: string | null;
  otherShifts: Array<{ start_at: string; end_at: string; work_date?: string }>;
  plannedTrips?: Array<{ startMs: number; endMs: number }>;
  overrideReason?: string | null;
}): string[] {
  const maxDay = mockOpsInt("MAX_WORK_HOURS_DAY", 10);
  const maxWeek = mockOpsInt("MAX_WORK_HOURS_WEEK", 48);
  const minRest = mockOpsInt("MIN_REST_HOURS", 12);
  const maxCont = mockOpsInt("MAX_DRIVING_CONTINUOUS_HOURS", 4);
  const workDate = vnDateOfMs(opts.startMs);
  const [weekStart, weekEnd] = weekBoundsIso(workDate);
  const warnings: string[] = [];

  const sameDayHours =
    (opts.endMs - opts.startMs) / 3600_000 +
    opts.otherShifts
      .filter((s) => (s.work_date ?? vnDateOfMs(Date.parse(s.start_at))) === workDate)
      .reduce((acc, s) => acc + (Date.parse(s.end_at) - Date.parse(s.start_at)) / 3600_000, 0);
  if (sameDayHours > maxDay) {
    warnings.push(`Vượt số giờ làm tối đa trong ngày (${sameDayHours.toFixed(1)}/${maxDay} giờ).`);
  }

  const sameWeekHours =
    (opts.endMs - opts.startMs) / 3600_000 +
    opts.otherShifts
      .filter((s) => {
        const wd = s.work_date ?? vnDateOfMs(Date.parse(s.start_at));
        return wd >= weekStart && wd <= weekEnd;
      })
      .reduce((acc, s) => acc + (Date.parse(s.end_at) - Date.parse(s.start_at)) / 3600_000, 0);
  if (sameWeekHours > maxWeek) {
    warnings.push(`Vượt số giờ làm tối đa trong tuần (${sameWeekHours.toFixed(1)}/${maxWeek} giờ, thứ Hai–Chủ nhật).`);
  }

  const minRestMs = minRest * 3600_000;
  let minGapMs: number | null = null;
  for (const s of opts.otherShifts) {
    const gapBefore = opts.startMs - Date.parse(s.end_at);
    const gapAfter = Date.parse(s.start_at) - opts.endMs;
    if (gapBefore >= 0 && gapBefore < minRestMs) {
      minGapMs = minGapMs === null ? gapBefore : Math.min(minGapMs, gapBefore);
    }
    if (gapAfter >= 0 && gapAfter < minRestMs) {
      minGapMs = minGapMs === null ? gapAfter : Math.min(minGapMs, gapAfter);
    }
  }
  if (minGapMs !== null) {
    warnings.push(`Thời gian nghỉ giữa hai ca dưới ${minRest} giờ (hiện tại ${(minGapMs / 3600_000).toFixed(1)}/${minRest} giờ).`);
  }

  if (opts.duty === "DRIVER" && opts.plannedTrips && opts.plannedTrips.length > 0) {
    const contHours = maxContinuousDrivingHours(opts.plannedTrips);
    if (contHours > maxCont) {
      warnings.push(
        `Tài xế vượt giờ lái xe liên tục tối đa (${contHours.toFixed(1)}/${maxCont} giờ, nghỉ dưới ${CONTINUOUS_DRIVING_BREAK_MINUTES} phút tính là liên tục).`,
      );
    }
  }

  if (warnings.length > 0 && !(opts.overrideReason && opts.overrideReason.trim())) {
    fail(422, "SOFT_CONSTRAINT_WARNING", warnings.join("; "));
  }
  return warnings;
}

export function getMockCompanyMeta(id: string): {
  business_code: string;
  active_routes_count: number;
  vehicle_count: number;
  status: "PENDING" | "ACTIVE" | "SUSPENDED" | "TERMINATED";
  status_reason: string | null;
} {
  const found = mockCompaniesBe10.find((c) => c.id === id);
  if (found) {
    return {
      business_code: found.business_code ?? "0300000000",
      active_routes_count: found.contracts.reduce((acc, ct) => acc + ct.routes.length, 0),
      vehicle_count: found.vehicle_count,
      status: found.status,
      status_reason: found.status_reason,
    };
  }
  return {
    business_code: id === "comp-htx" ? "0301234567" : "0300000000",
    active_routes_count: id === "comp-htx" ? 2 : 1,
    vehicle_count: id === "comp-htx" ? 2 : 1,
    status: "ACTIVE",
    status_reason: null,
  };
}

export function listMockCompaniesBe10(): CompanyDetailBe10[] {
  return mockCompaniesBe10;
}

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

/**
 * Sắp lại valid_to cho cả chuỗi (route_id, direction, day_type) theo thứ tự valid_from tăng dần.
 * Giữ nguyên khoảng trống có chủ ý trừ khi bản liền trước của bản bị xóa/dời khớp releasedPrevEnd.
 */
export function recomputeMockTimetableChain(
  routeId: string,
  direction: "OUT" | "BACK",
  dayType: TimetableItem["day_type"],
  opts?: { releasedPrevEnd?: string; releasedNewTo?: string | null; resetId?: string },
): void {
  const chain = mockTimetables
    .filter((t) => t.route_id === routeId && t.direction === direction && t.day_type === dayType)
    .sort((a, b) => a.valid_from.localeCompare(b.valid_from) || a.id.localeCompare(b.id));
  if (opts?.releasedPrevEnd) {
    for (const item of chain) {
      if (item.id !== opts.resetId && item.valid_to === opts.releasedPrevEnd) {
        item.valid_to = opts.releasedNewTo ?? null;
      }
    }
  }
  for (let i = 0; i < chain.length; i += 1) {
    const item = chain[i];
    const isReset = Boolean(opts?.resetId && item.id === opts.resetId);
    if (i === chain.length - 1) {
      if (isReset || item.valid_to === null) item.valid_to = null;
    } else {
      const maxVt = addDaysIso(chain[i + 1].valid_from, -1);
      if (isReset || item.valid_to === null || item.valid_to > maxVt) {
        item.valid_to = maxVt;
      }
    }
  }
}

export const dot8Endpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/timetables",
    roles: ["MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY"],
    handle: ({ query }) => {
      const rid = query.get("route_id");
      const dt = query.get("day_type");
      return {
        items: mockTimetables.filter((t) => (!rid || t.route_id === rid) && (!dt || t.day_type === dt)),
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/timetables",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ body }) => {
      const validFrom = str(body.valid_from);
      if (!validFrom || validFrom <= vnDay()) {
        return fail(422, "EFFECTIVE_DATE_INVALID", "Ngày hiệu lực của lịch chạy mới phải sau hôm nay.");
      }
      const routeId = str(body.route_id) || "route-150";
      const direction = (str(body.direction) as "OUT" | "BACK") || "OUT";
      const dayType = (str(body.day_type) as TimetableItem["day_type"]) || "WEEKDAY";
      const mode = (str(body.mode) as TimetableItem["mode"]) || "HEADWAY";
      const rules = { ...((body.headway_rules as Record<string, unknown>) ?? {}) };
      const rawDur = body.duration_min ?? rules.duration_min;
      const dur = Number(rawDur);
      if (!rawDur || !Number.isFinite(dur) || dur < 5 || dur > 300) {
        return fail(422, "VALIDATION_ERROR", "Bắt buộc nhập thời gian chạy một chuyến (5–300 phút).");
      }
      rules.duration_min = dur;
      if (mockTimetables.some((t) => t.route_id === routeId && t.direction === direction && t.day_type === dayType && t.valid_from === validFrom)) {
        return fail(409, "TIMETABLE_EXISTS", "Đã có lịch chạy cùng tuyến, chiều, loại ngày và ngày hiệu lực này.");
      }
      const route = [ROUTE_150, ROUTE_008, ROUTE_019].find((r) => r.id === routeId);
      const depList = Array.isArray(body.departure_times) ? (body.departure_times as string[]) : null;
      const tripsCount =
        mode === "LIST"
          ? Math.max(1, (depList ?? (Array.isArray(rules.departure_times) ? (rules.departure_times as string[]) : [])).length)
          : Math.max(1, Math.floor(900 / Math.max(1, Number(rules.headway_min) || 15)) + 1);
      if (depList && depList.length > 0) rules.departure_times = depList;
      const item: TimetableItem = {
        id: `tt-${Date.now()}`,
        route_id: routeId,
        route_ref: route?.ref ?? "150",
        route_name: route?.name ?? "Tuyến mẫu",
        direction,
        day_type: dayType,
        mode,
        headway_rules: rules,
        valid_from: validFrom,
        valid_to: null,
        trips_count: tripsCount,
        affected_shift_dates: mockDispatch
          .filter((d) => d.route?.id === routeId && d.work_date >= validFrom && d.status !== "CANCELLED")
          .map((d) => d.work_date)
          .filter((v, i, a) => a.indexOf(v) === i),
      };
      mockTimetables.unshift(item);
      recomputeMockTimetableChain(routeId, direction, dayType, { resetId: item.id });
      return created(item);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/timetables/{id}/trips",
    roles: ["MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY"],
    handle: ({ params }) => ({
      timetable_id: params.id,
      items: [
        { id: "pt-1", departure_time: "05:30", arrival_time: "06:25" },
        { id: "pt-2", departure_time: "06:00", arrival_time: "06:55" },
      ],
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/timetables/{id}/generate-trips",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params }) => ({
      timetable_id: params.id,
      items: [
        { id: "pt-1", departure_time: "05:30", arrival_time: "06:25" },
        { id: "pt-2", departure_time: "06:00", arrival_time: "06:55" },
      ],
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/company/routes",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, query }) => {
      const d = query.get("date") ?? vnDay();
      const cid = auth.has("ADMIN", "MANAGER:CENTER_OPS") ? (query.get("company_id") ?? "comp-samco") : auth.user.company_id;
      const comp = mockCompaniesBe10.find((c) => c.id === cid);
      const routes: Array<{ id: string; ref: string; name: string }> = [];
      const seen = new Set<string>();
      for (const ct of comp?.contracts ?? []) {
        if (ct.starts_on <= d && ct.ends_on >= d) {
          for (const rt of ct.routes) {
            if (rt.valid_from <= d && rt.valid_to >= d && !seen.has(rt.route_id)) {
              seen.add(rt.route_id);
              routes.push({ id: rt.route_id, ref: rt.ref, name: rt.name });
            }
          }
        }
      }
      return { date: d, items: routes };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/assignments/generate-shifts",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, body }) => {
      const wd = str(body.work_date) || vnDay();
      if (wd < vnDay()) fail(422, "ASSIGNMENT_IN_PAST", "Không thể sinh ca có giờ kết thúc đã qua.");
      const cid = auth.user.company_id ?? "comp-samco";
      const rid = str(body.route_id);
      const comp = mockCompaniesBe10.find((c) => c.id === cid);
      let matchedRoute: { id: string; ref: string; name: string } | null = null;
      for (const ct of comp?.contracts ?? []) {
        if (ct.starts_on <= wd && ct.ends_on >= wd) {
          for (const rt of ct.routes) {
            if (rt.route_id === rid && rt.valid_from <= wd && rt.valid_to >= wd) {
              matchedRoute = { id: rt.route_id, ref: rt.ref, name: rt.name };
              break;
            }
          }
        }
      }
      if (!matchedRoute) {
        fail(403, "CONTRACT_ROUTE_FORBIDDEN", "Đơn vị không có hợp đồng khai thác tuyến này vào ngày đã chọn.");
      }
      const existing = mockDispatch.filter(
        (d) => d.company_id === cid && d.work_date === wd && d.route?.id === rid,
      );
      if (existing.length > 0) {
        return created({
          idempotent: true,
          warnings: [],
          items: existing.map((d) => ({
            id: d.id,
            vehicle_plate: d.vehicle_plate,
            user_id: d.user_id,
            start_at: d.start_at,
            end_at: d.end_at,
            status: d.status,
            planned_trip_count: d.planned_trips,
          })),
        });
      }
      const n = Math.max(1, Number(body.num_vehicles ?? 2));
      const pool = mockVehicles.filter((v) => v.company_id === cid && v.status === "ACTIVE" && !v.badge_expired);
      if (pool.length === 0) fail(409, "NO_VEHICLES_AVAILABLE", "Không có xe hoạt động còn phù hiệu.");
      const duty = (str(body.duty) as "DRIVER" | "ATTENDANT") || "ATTENDANT";
      const maxDayHours = mockOpsInt("MAX_WORK_HOURS_DAY", 10);
      const maxContHours = mockOpsInt("MAX_DRIVING_CONTINUOUS_HOURS", 4);
      const createdItems: MockDispatchShift[] = [];
      const unassignedTrips: Array<{ planned_trip_id: string; departure_time: string; arrival_time: string; direction: string; reason: string }> = [];
      for (let i = 0; i < n; i++) {
        const plate = pool[i % pool.length].plate;
        const id = `gen-${Date.now()}-${i}`;
        const startHour = 6 + i * 2;
        const dep1 = `${String(startHour).padStart(2, "0")}:00`;
        const arr1 = `${String(startHour).padStart(2, "0")}:55`;
        const dep2 = `${String(startHour + 1).padStart(2, "0")}:15`;
        const arr2 = `${String(startHour + 2).padStart(2, "0")}:10`;
        const trips: ShiftPlannedTripItem[] = [
          { id: `spt-${id}-1`, direction: "OUT", departure_time: dep1, arrival_time: arr1 },
          { id: `spt-${id}-2`, direction: "BACK", departure_time: dep2, arrival_time: arr2 },
        ];
        const kept: ShiftPlannedTripItem[] = [];
        for (const t of trips) {
          const nextTrips = [...kept, t];
          const ivs = plannedTripIntervals(wd, nextTrips);
          const spanH = (Math.max(...ivs.map((x) => x.endMs)) - Math.min(...ivs.map((x) => x.startMs))) / 3600_000;
          const contH = duty === "DRIVER" ? maxContinuousDrivingHours(ivs) : 0;
          if (spanH > maxDayHours || contH > maxContHours) {
            unassignedTrips.push({
              planned_trip_id: t.id,
              departure_time: t.departure_time,
              arrival_time: t.arrival_time,
              direction: t.direction,
              reason: "THRESHOLD_EXCEEDED",
            });
            continue;
          }
          kept.push(t);
        }
        if (kept.length === 0) continue;
        const item: MockDispatchShift = {
          id,
          company_id: cid,
          work_date: wd,
          user_id: null,
          user_name: null,
          role: "CREW",
          duty,
          pos_holder: true,
          route: matchedRoute,
          vehicle_plate: plate,
          counter_location: null,
          start_at: `${wd}T${kept[0].departure_time}:00+07:00`,
          end_at: `${wd}T${kept[kept.length - 1].arrival_time}:00+07:00`,
          status: "DRAFT",
          shift_id: null,
          shift_status: null,
          planned_trips: kept.length,
          actual_trips: 0,
          has_approved_absence: false,
        };
        mockDispatch.push(item);
        mockShiftTrips.set(id, kept);
        createdItems.push(item);
      }
      return created({
        idempotent: false,
        warnings: unassignedTrips.length
          ? [`Còn ${unassignedTrips.length} chuyến chưa xếp được để tránh vượt ngưỡng giờ làm mỗi ngày hoặc lái liên tục.`]
          : [],
        unassigned_trips: unassignedTrips,
        items: createdItems.map((d) => ({
          id: d.id,
          vehicle_plate: d.vehicle_plate,
          user_id: d.user_id,
          start_at: d.start_at,
          end_at: d.end_at,
          status: d.status,
          planned_trip_count: d.planned_trips,
        })),
      });
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/assignments/{id}/trips",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, params }) => {
      const row = mockDispatch.find((d) => d.id === params.id);
      if (!row || (auth.has("MANAGER:COMPANY") && !auth.has("ADMIN", "MANAGER:CENTER_OPS") && row.company_id !== auth.user.company_id)) {
        notFound("Ca phân công");
      }
      return {
        shift_assignment_id: row.id,
        items: mockShiftTrips.get(row.id) ?? [],
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/assignments/{id}/trips",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params, body }) => {
      const target = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!target) notFound("Ca phân công đích");
      if (target.shift_id || target.status === "OPEN" || target.status === "DONE" || target.status === "CANCELLED") {
        fail(409, "SHIFT_ALREADY_OPEN", "Ca đích đã mở hoặc đã đóng, không thể chuyển chuyến vào.");
      }
      const tripIds = Array.isArray(body.planned_trip_ids) ? body.planned_trip_ids.map(String) : [];
      if (tripIds.length === 0) fail(422, "VALIDATION_ERROR", "Cần chọn ít nhất một chuyến dự kiến.");

      const toMove: Array<{ from: MockDispatchShift; trip: ShiftPlannedTripItem }> = [];
      for (const tid of tripIds) {
        let foundPair: { from: MockDispatchShift; trip: ShiftPlannedTripItem } | null = null;
        for (const [asgId, list] of mockShiftTrips.entries()) {
          const trip = list.find((t) => t.id === tid);
          if (trip) {
            const src = mockDispatch.find((d) => d.id === asgId);
            if (src) foundPair = { from: src, trip };
            break;
          }
        }
        if (!foundPair || foundPair.from.company_id !== target.company_id) {
          fail(404, "NOT_FOUND", "Không tìm thấy chuyến dự kiến trong đơn vị.");
        }
        const src = foundPair.from;
        if (src.shift_id || src.status === "OPEN" || src.status === "DONE" || src.status === "CANCELLED") {
          fail(409, "SHIFT_ALREADY_OPEN", "Ca nguồn đã mở hoặc đã đóng, không thể chuyển chuyến.");
        }
        if (src.route?.id !== target.route?.id) {
          fail(422, "VALIDATION_ERROR", "Hai ca phải thuộc cùng một tuyến.");
        }
        if (src.work_date !== target.work_date) {
          fail(422, "VALIDATION_ERROR", "Hai ca phải thuộc cùng một ngày làm việc.");
        }
        toMove.push(foundPair);
      }

      const existingTargetTrips = mockShiftTrips.get(target.id) ?? [];
      const toMin = (hhmm: string) => {
        const [h, m] = hhmm.split(":").map(Number);
        return h * 60 + m;
      };
      for (const { trip } of toMove) {
        const s1 = toMin(trip.departure_time);
        const e1 = toMin(trip.arrival_time);
        for (const ex of existingTargetTrips) {
          if (tripIds.includes(ex.id)) continue;
          const s2 = toMin(ex.departure_time);
          const e2 = toMin(ex.arrival_time);
          if (s1 < e2 && s2 < e1) {
            fail(409, "SHIFT_OVERLAP", "Chuyến cần chuyển trùng giờ với chuyến đã có ở ca đích.");
          }
        }
      }

      // Kiểm tra ngưỡng mềm trước khi chuyển chuyến
      const proposedTrips = [...existingTargetTrips, ...toMove.filter((p) => p.from.id !== target.id).map((p) => p.trip)];
      if (proposedTrips.length > 0) {
        const ivs = plannedTripIntervals(target.work_date, proposedTrips);
        const startMs = Math.min(...ivs.map((x) => x.startMs));
        const endMs = Math.max(...ivs.map((x) => x.endMs));
        if (target.user_id) {
          const otherShifts = mockDispatch.filter(
            (d) =>
              d.id !== target.id &&
              d.user_id === target.user_id &&
              d.status !== "CANCELLED" &&
              d.status !== "NEEDS_REPLACEMENT",
          );
          checkMockShiftSoftConstraints({
            startMs,
            endMs,
            duty: target.duty,
            otherShifts,
            plannedTrips: ivs,
            overrideReason: str(body.override_reason),
          });
        } else if (target.duty === "DRIVER") {
          const maxCont = mockOpsInt("MAX_DRIVING_CONTINUOUS_HOURS", 4);
          const contH = maxContinuousDrivingHours(ivs);
          if (contH > maxCont && !str(body.override_reason)) {
            fail(
              422,
              "SOFT_CONSTRAINT_WARNING",
              `Tài xế vượt giờ lái xe liên tục tối đa (${contH.toFixed(1)}/${maxCont} giờ, nghỉ dưới ${CONTINUOUS_DRIVING_BREAK_MINUTES} phút tính là liên tục).`,
            );
          }
        }
      }

      // Di chuyển các chuyến và cập nhật lại số chuyến + khung giờ hai ca
      const touched = new Set<MockDispatchShift>([target]);
      for (const { from, trip } of toMove) {
        if (from.id === target.id) continue;
        const srcList = mockShiftTrips.get(from.id) ?? [];
        mockShiftTrips.set(from.id, srcList.filter((t) => t.id !== trip.id));
        existingTargetTrips.push(trip);
        touched.add(from);
      }
      existingTargetTrips.sort((a, b) => a.departure_time.localeCompare(b.departure_time));
      mockShiftTrips.set(target.id, existingTargetTrips);
      for (const s of touched) {
        const list = mockShiftTrips.get(s.id) ?? [];
        s.planned_trips = list.length;
        if (list.length > 0) {
          const sorted = [...list].sort((a, b) => a.departure_time.localeCompare(b.departure_time));
          s.start_at = `${s.work_date}T${sorted[0].departure_time}:00+07:00`;
          s.end_at = `${s.work_date}T${sorted[sorted.length - 1].arrival_time}:00+07:00`;
        }
      }

      return {
        shift_assignment_id: target.id,
        planned_trip_count: existingTargetTrips.length,
      };
    },
  },
  {
    method: "PUT",
    pattern: "/api/v1/admin/assignments/{id}/assign",
    roles: ["MANAGER:COMPANY"],
    handle: ({ state, auth, params, body }) => {
      const row = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!row) notFound("Ca phân công");
      if (row.status === "OPEN" || row.status === "DONE" || row.status === "CANCELLED") {
        fail(409, "SHIFT_ALREADY_OPEN", "Không thể đổi người hay sửa ca đang chạy.");
      }
      const uid = str(body.user_id);
      const user = state.users.find((u) => u.id === uid && u.company_id === auth.user.company_id);
      if (!user) notFound("Nhân viên");
      const startMs = Date.parse(row.start_at);
      const endMs = Date.parse(row.end_at);
      const otherShifts = mockDispatch.filter(
        (d) => d.id !== row.id && d.user_id === uid && d.status !== "CANCELLED" && d.status !== "NEEDS_REPLACEMENT",
      );
      if (otherShifts.some((d) => Date.parse(d.start_at) < endMs && startMs < Date.parse(d.end_at))) {
        fail(409, "SHIFT_OVERLAP", "Nhân viên đã có ca trùng khung giờ này.");
      }
      const warnings = checkMockShiftSoftConstraints({
        startMs,
        endMs,
        duty: row.duty,
        otherShifts,
        plannedTrips: plannedTripIntervals(row.work_date, mockShiftTrips.get(row.id) ?? []),
        overrideReason: str(body.override_reason),
      });
      row.user_id = user.id;
      row.user_name = user.full_name;
      if (str(body.vehicle_plate)) row.vehicle_plate = str(body.vehicle_plate).toUpperCase();
      row.status = "PUBLISHED";
      return {
        id: row.id,
        user_id: row.user_id,
        vehicle_plate: row.vehicle_plate,
        start_at: row.start_at,
        end_at: row.end_at,
        status: "PUBLISHED",
        warnings,
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/dispatch/today",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, query }) => {
      const date = query.get("date") ?? vnDay();
      const cid = auth.has("ADMIN", "MANAGER:CENTER_OPS") ? query.get("company_id") : auth.user.company_id;
      return {
        date,
        items: getMockDispatchForDate(cid, date),
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/dispatch/{id}/mark-absent",
    roles: ["MANAGER:COMPANY"],
    handle: ({ state, auth, params }) => {
      const row = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!row) notFound("Ca phân công");
      if (row.status === "OPEN" || row.status === "DONE") {
        fail(409, "ASSIGNMENT_NOT_CHANGEABLE", "Ca đang mở hoặc đã đóng, không báo vắng được.");
      }
      row.status = "NEEDS_REPLACEMENT";
      const replacements = replacementsFor(state.users, row);
      return {
        id: row.id,
        status: "NEEDS_REPLACEMENT",
        replacements,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/dispatch/{id}/unmark-absent",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params }) => {
      const row = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!row) notFound("Ca phân công");
      if (row.status !== "NEEDS_REPLACEMENT" || !row.user_id) {
        fail(409, "INVALID_STATUS", "Chỉ bỏ báo vắng khi ca đang chờ người thay.");
      }
      if (
        mockAbsences.some(
          (a) =>
            a.user_id === row.user_id &&
            a.status === "APPROVED" &&
            a.from_date <= row.work_date &&
            a.to_date >= row.work_date,
        )
      ) {
        fail(409, "STAFF_ON_LEAVE", "Nhân viên đang có đơn nghỉ đã duyệt trong ngày này.");
      }
      row.status = "PUBLISHED";
      return { id: row.id, status: "PUBLISHED" };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/dispatch/{id}/swap-vehicle",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params, body }) => {
      const row = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!row) notFound("Ca phân công");
      const newPlate = str(body.vehicle_plate).toUpperCase();
      if (!newPlate) fail(422, "VALIDATION_ERROR", "Vui lòng chọn biển số xe thay thế.");
      if (row.status === "OPEN" || row.status === "DONE") {
        fail(409, "ASSIGNMENT_NOT_CHANGEABLE", "Chỉ đổi được xe của ca chưa mở.");
      }
      if (newPlate === row.vehicle_plate) fail(422, "VALIDATION_ERROR", "Ca đang dùng đúng xe này.");
      const veh = mockVehicles.find(
        (v) => v.company_id === auth.user.company_id && v.plate === newPlate && v.status === "ACTIVE" && !v.badge_expired,
      );
      if (!veh) fail(404, "VEHICLE_NOT_FOUND", "Không tìm thấy xe hợp lệ để thay thế.");
      const oldPlate = row.vehicle_plate;
      row.vehicle_plate = newPlate;
      return {
        assignment_id: row.id,
        old_vehicle_plate: oldPlate,
        vehicle_plate: newPlate,
        updated_assignments: 1,
        reason: str(body.reason) || "Xe hỏng",
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/dispatch/{id}/replacements",
    roles: ["MANAGER:COMPANY"],
    handle: ({ state, auth, params }) => {
      const row = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!row) notFound("Ca phân công");
      const items = replacementsFor(state.users, row);
      return { assignment_id: row.id, items };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/dispatch/{id}/replace",
    roles: ["MANAGER:COMPANY"],
    handle: ({ state, auth, params, body }) => {
      const row = mockDispatch.find((d) => d.id === params.id && d.company_id === auth.user.company_id);
      if (!row) notFound("Ca phân công");
      const uid = str(body.user_id);
      const user = state.users.find((u) => u.id === uid && u.company_id === auth.user.company_id && u.status === "ACTIVE");
      if (!user) notFound("Nhân viên thay thế");
      if (
        mockAbsences.some(
          (a) => a.user_id === uid && a.status === "APPROVED" && a.from_date <= row.work_date && a.to_date >= row.work_date,
        )
      ) {
        fail(409, "STAFF_ON_LEAVE", "Nhân viên đang có đơn nghỉ đã duyệt trong ngày này.");
      }
      const startMs = Date.parse(row.start_at);
      const endMs = Date.parse(row.end_at);
      const otherShifts = mockDispatch.filter(
        (d) => d.id !== row.id && d.user_id === uid && d.status !== "CANCELLED" && d.status !== "NEEDS_REPLACEMENT",
      );
      if (otherShifts.some((d) => Date.parse(d.start_at) < endMs && startMs < Date.parse(d.end_at))) {
        fail(409, "SHIFT_OVERLAP", "Nhân viên đã có ca trùng khung giờ này.");
      }
      const warnings = checkMockShiftSoftConstraints({
        startMs,
        endMs,
        duty: row.duty,
        otherShifts,
        plannedTrips: plannedTripIntervals(row.work_date, mockShiftTrips.get(row.id) ?? []),
        overrideReason: str(body.override_reason),
      });
      row.user_id = user.id;
      row.user_name = user.full_name ?? user.username ?? "";
      row.status = "PUBLISHED";
      return {
        id: row.id,
        user_id: row.user_id,
        vehicle_plate: row.vehicle_plate,
        start_at: row.start_at,
        end_at: row.end_at,
        status: "PUBLISHED",
        warnings,
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/absences",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, query }) => {
      const st = query.get("status");
      const cid = auth.has("ADMIN", "MANAGER:CENTER_OPS") ? query.get("company_id") : auth.user.company_id;
      return {
        items: mockAbsences
          .filter((a) => (!cid || a.company_id === cid) && (!st || a.status === st))
          .map((a) => ({
            ...a,
            affected_shifts_count: mockDispatch.filter(
              (d) =>
                d.user_id === a.user_id &&
                (d.status === "DRAFT" || d.status === "PUBLISHED") &&
                d.work_date >= a.from_date &&
                d.work_date <= a.to_date,
            ).length,
          })),
        next_cursor: null,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/absences/{id}/review",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params, body }) => {
      const a = mockAbsences.find((x) => x.id === params.id && x.company_id === auth.user.company_id);
      if (!a) notFound("Đơn xin nghỉ");
      if (a.status !== "PENDING") fail(409, "INVALID_STATUS", "Đơn nghỉ không còn chờ duyệt.");
      const dec = String(body.decision ?? "APPROVED") as "APPROVED" | "REJECTED";
      if (dec === "REJECTED" && !String(body.reject_reason ?? "").trim()) {
        fail(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối.");
      }
      a.status = dec;
      a.reject_reason = dec === "REJECTED" ? String(body.reject_reason) : null;
      a.reviewed_by_name = auth.user.full_name;
      a.reviewed_at = iso();
      let affected = 0;
      if (dec === "APPROVED") {
        for (const d of mockDispatch) {
          if (
            d.user_id === a.user_id &&
            (d.status === "DRAFT" || d.status === "PUBLISHED") &&
            d.work_date >= a.from_date &&
            d.work_date <= a.to_date
          ) {
            d.status = "NEEDS_REPLACEMENT";
            affected += 1;
          }
        }
      }
      return { id: a.id, status: a.status, affected_shifts: affected };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/pay-rates",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: () => ({ items: mockPayRates }),
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-rates",
    roles: ["MANAGER:COMPANY"],
    handle: ({ body }) => {
      const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
      if (String(body.valid_from) < today && mockPayRates.some((r) => r.duty === body.duty))
        fail(422, "PAY_RATE_BACKDATED", "Đơn giá mới chỉ có hiệu lực từ hôm nay trở đi.");
      const item: PayRateItem = {
        id: `pr-${Date.now()}`,
        company_id: "comp-samco",
        duty: (body.duty as PayRateItem["duty"]) ?? "ATTENDANT",
        unit: (body.unit as PayRateItem["unit"]) ?? "TRIP",
        rate: Number(body.rate ?? 60000),
        valid_from: String(body.valid_from ?? "2027-01-01"),
        valid_to: null,
      };
      // Cùng ngày: bản sau thắng; bản cũ hơn thì đóng hạn trước một ngày
      const sameDay = mockPayRates.findIndex((r) => r.duty === item.duty && r.valid_from === item.valid_from);
      if (sameDay >= 0) mockPayRates.splice(sameDay, 1);
      for (const r of mockPayRates) {
        if (r.duty === item.duty && r.valid_from < item.valid_from && (!r.valid_to || r.valid_to >= item.valid_from)) {
          r.valid_to = new Date(Date.parse(item.valid_from) - 86_400_000).toISOString().slice(0, 10);
        }
      }
      mockPayRates.unshift(item);
      return created(item);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/pay-bonus-rules",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, query }) => {
      const cid = auth.has("ADMIN", "MANAGER:CENTER_OPS") ? query.get("company_id") : auth.user.company_id;
      return { items: mockBonusRules.filter((r) => !cid || r.company_id === cid) };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-bonus-rules",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, body }) => {
      const vf = str(body.valid_from);
      if (!vf || !vf.endsWith("-01")) fail(422, "VALIDATION_ERROR", "Mốc thưởng chỉ có hiệu lực từ ngày mùng 1 của tháng.");
      const curFirst = `${vnDay().slice(0, 7)}-01`;
      const cid = auth.user.company_id ?? "comp-samco";
      const duty = (body.duty as PayBonusRuleItem["duty"]) ?? "ATTENDANT";
      const metric = (body.metric as PayBonusRuleItem["metric"]) ?? "TRIPS";
      if (vf < curFirst && mockBonusRules.some((r) => r.company_id === cid && r.duty === duty && r.metric === metric)) {
        fail(422, "BONUS_RULE_BACKDATED", "Mốc thưởng không được lùi về tháng đã qua.");
      }
      const item: PayBonusRuleItem = {
        id: `pbr-${Date.now()}`,
        company_id: cid,
        duty,
        metric,
        threshold: Number(body.threshold ?? 200),
        amount: Number(body.amount ?? 4000),
        valid_from: vf,
        valid_to: null,
        created_by: auth.user.id,
        created_at: iso(),
      };
      const same = mockBonusRules.findIndex(
        (r) => r.company_id === cid && r.duty === duty && r.metric === metric && r.threshold === item.threshold && r.valid_from === vf,
      );
      if (same >= 0) mockBonusRules.splice(same, 1);
      mockBonusRules.unshift(item);
      return created(item);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-bonus-rules/{id}/close",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params, body }) => {
      const rule = mockBonusRules.find((r) => r.id === params.id && r.company_id === auth.user.company_id);
      if (!rule) notFound("Mốc thưởng");
      const today = vnDay();
      const [y, m] = today.split("-").map(Number);
      const lastDay = `${y}-${String(m).padStart(2, "0")}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
      const vt = str(body.valid_to) || (rule.valid_from > lastDay ? rule.valid_from : lastDay);
      const lastOfPrev = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      if (vt < lastOfPrev) fail(422, "BONUS_RULE_BACKDATED", "Không đóng mốc lùi vào tháng đã qua.");
      if (vt < rule.valid_from) fail(422, "VALIDATION_ERROR", "Ngày đóng hạn không được trước ngày bắt đầu hiệu lực.");
      rule.valid_to = vt;
      return rule;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/pay-adjustments",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, query }) => {
      const cid = auth.has("ADMIN", "MANAGER:CENTER_OPS") ? query.get("company_id") : auth.user.company_id;
      const month = query.get("month");
      const status = query.get("status");
      const uid = query.get("user_id");
      return {
        items: mockPayAdjustments.filter(
          (a) =>
            (!cid || a.company_id === cid) &&
            (!month || a.month === month.slice(0, 7)) &&
            (!status || a.status === status) &&
            (!uid || a.user_id === uid),
        ),
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-adjustments",
    roles: ["MANAGER:COMPANY"],
    handle: ({ state, auth, body }) => {
      const reason = str(body.reason);
      if (!reason) fail(422, "REASON_REQUIRED", "Bắt buộc nhập lý do.");
      const month = str(body.month).slice(0, 7);
      const curM = vnDay().slice(0, 7);
      const [cy, cm] = curM.split("-").map(Number);
      const prevM = cm === 1 ? `${cy - 1}-12` : `${cy}-${String(cm - 1).padStart(2, "0")}`;
      if (month !== curM && month !== prevM) {
        fail(422, "ADJUSTMENT_MONTH_OUT_OF_RANGE", "Chỉ được tạo khoản riêng cho tháng hiện tại hoặc tháng trước.");
      }
      const user = state.users.find((u) => u.id === body.user_id && u.company_id === auth.user.company_id);
      if (!user) notFound("Nhân viên");
      const kind = (body.kind as PayAdjustmentKind) ?? "ALLOWANCE";
      const amount = Number(body.amount);
      const correctsId = str(body.corrects_id) || null;
      if (kind === "CORRECTION") {
        if (!(amount < 0)) fail(422, "VALIDATION_ERROR", "Khoản trừ cộng nhầm phải là số âm.");
        const target = mockPayAdjustments.find(
          (a) => a.id === correctsId && a.company_id === auth.user.company_id,
        );
        if (!target) notFound("Khoản lương gốc");
        if (target.user_id !== user.id || target.status !== "APPROVED" || target.kind === "CORRECTION") {
          fail(422, "CORRECTION_TARGET_INVALID", "Khoản gốc không hợp lệ.");
        }
        const used = mockPayAdjustments
          .filter((a) => a.corrects_id === target.id && (a.status === "PENDING" || a.status === "APPROVED"))
          .reduce((s, a) => s + Math.abs(a.amount), 0);
        if (used + Math.abs(amount) > target.amount) {
          fail(422, "CORRECTION_EXCEEDS_ORIGINAL", "Tổng số trừ vượt quá khoản gốc.");
        }
      } else if (!(amount > 0) || correctsId) {
        fail(422, "VALIDATION_ERROR", "Khoản cộng phải là số dương.");
      }
      const item: PayAdjustmentItem = {
        id: `padj-${Date.now()}`,
        company_id: auth.user.company_id ?? "comp-samco",
        user_id: user.id,
        user_name: user.full_name ?? user.username ?? "",
        month,
        kind,
        amount,
        reason,
        corrects_id: correctsId,
        status: "PENDING",
        created_by: auth.user.id,
        created_by_name: auth.user.full_name ?? "",
        created_at: iso(),
        reviewed_by: null,
        reviewed_by_name: null,
        reviewed_at: null,
        review_note: null,
        voided_by: null,
        voided_by_name: null,
        voided_at: null,
        void_reason: null,
      };
      mockPayAdjustments.unshift(item);
      return created(item);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-adjustments/{id}/review",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params, body }) => {
      const a = mockPayAdjustments.find((x) => x.id === params.id && x.company_id === auth.user.company_id);
      if (!a) notFound("Khoản lương");
      if (a.status !== "PENDING") fail(409, "INVALID_STATUS", "Khoản không còn chờ duyệt.");
      if (a.created_by === auth.user.id) fail(403, "SELF_APPROVAL_FORBIDDEN", "Không thể tự duyệt khoản do mình tạo.");
      const dec = str(body.decision) as "APPROVED" | "REJECTED";
      const note = str(body.note) || null;
      if (dec === "REJECTED" && !note) fail(422, "REASON_REQUIRED", "Bắt buộc nhập lý do từ chối.");
      a.status = dec;
      a.reviewed_by = auth.user.id;
      a.reviewed_by_name = auth.user.full_name ?? "";
      a.reviewed_at = iso();
      a.review_note = note;
      return a;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-adjustments/{id}/withdraw",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params }) => {
      const a = mockPayAdjustments.find((x) => x.id === params.id && x.company_id === auth.user.company_id);
      if (!a) notFound("Khoản lương");
      if (a.status !== "PENDING") fail(409, "INVALID_STATUS", "Chỉ rút được khoản đang chờ duyệt.");
      if (a.created_by !== auth.user.id) fail(403, "FORBIDDEN", "Chỉ người tạo mới rút được.");
      a.status = "WITHDRAWN";
      return a;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/pay-adjustments/{id}/void",
    roles: ["MANAGER:COMPANY"],
    handle: ({ auth, params, body }) => {
      const reason = str(body.reason);
      if (!reason) fail(422, "REASON_REQUIRED", "Bắt buộc nhập lý do hủy.");
      const a = mockPayAdjustments.find((x) => x.id === params.id && x.company_id === auth.user.company_id);
      if (!a) notFound("Khoản lương");
      if (a.status === "VOIDED") fail(409, "ALREADY_VOIDED", "Khoản đã bị hủy trước đó.");
      if (a.status !== "APPROVED") fail(409, "INVALID_STATUS", "Chỉ hủy được khoản đã duyệt.");
      if (a.created_by === auth.user.id) fail(403, "SELF_APPROVAL_FORBIDDEN", "Quản lý khác người tạo mới được hủy.");
      a.status = "VOIDED";
      a.voided_by = auth.user.id;
      a.voided_by_name = auth.user.full_name ?? "";
      a.voided_at = iso();
      a.void_reason = reason;
      return a;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/payroll/preview",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ auth, query }) => {
      const month = (query.get("month") ?? currentMonthStr()).slice(0, 7);
      const cid = auth.has("ADMIN", "MANAGER:CENTER_OPS") ? (query.get("company_id") ?? "comp-samco") : (auth.user.company_id ?? "comp-samco");
      const firstDay = `${month}-01`;
      const activeRules = mockBonusRules.filter(
        (r) => r.company_id === cid && r.valid_from <= firstDay && (!r.valid_to || r.valid_to >= firstDay),
      );
      const rateOf = (duty: PayRateItem["duty"]) =>
        mockPayRates.find((r) => r.company_id === cid && r.duty === duty && r.valid_from <= firstDay && (!r.valid_to || r.valid_to >= firstDay));
      const baseStaff =
        cid === "comp-samco"
          ? [
              { user_id: "user-samco-crew1", full_name: "Nguyễn Minh Quân", duty: "ATTENDANT" as const, shifts: 22, trips: 210, hours: 176, days: 22 },
              { user_id: "user-samco-crew2", full_name: "Trần Văn Bình", duty: "ATTENDANT" as const, shifts: 20, trips: 192, hours: 160, days: 20 },
              { user_id: "user-samco-cashier1", full_name: "Lê Thu Hà", duty: "CASHIER" as const, shifts: 22, trips: 0, hours: 176, days: 22 },
            ]
          : [];
      const monthAdjs = mockPayAdjustments.filter((a) => a.company_id === cid && a.month === month);
      const items = baseStaff.map((s) => {
        const pr = rateOf(s.duty);
        const rate = pr?.rate ?? 0;
        const unit = pr?.unit ?? (s.duty === "CASHIER" ? "HOUR" : "TRIP");
        const basePay = unit === "TRIP" ? s.trips * rate : Math.round(s.hours * rate);
        const bonuses: PayBonusApplied[] = [];
        const nextMilestones: PayNextMilestone[] = [];
        for (const [metric, val] of [["TRIPS", s.trips], ["DAYS", s.days]] as const) {
          const rules = activeRules.filter((r) => r.duty === s.duty && r.metric === metric);
          const achieved = rules.filter((r) => r.threshold <= val).sort((a, b) => b.threshold - a.threshold);
          if (achieved[0]) {
            const best = achieved[0];
            bonuses.push({
              rule_id: best.id,
              duty: s.duty,
              metric,
              threshold: best.threshold,
              unit_amount: best.amount,
              achieved_value: val,
              amount: metric === "TRIPS" ? best.amount * val : best.amount,
            });
          }
          const higher = rules.filter((r) => r.threshold > val).sort((a, b) => a.threshold - b.threshold);
          if (higher[0]) {
            const nxt = higher[0];
            nextMilestones.push({
              rule_id: nxt.id,
              duty: s.duty,
              metric,
              threshold: nxt.threshold,
              amount: nxt.amount,
              current: val,
              remaining: nxt.threshold - val,
            });
          }
        }
        const bonusPay = bonuses.reduce((acc, b) => acc + b.amount, 0);
        const userAdjs = monthAdjs.filter((a) => a.user_id === s.user_id);
        const approvedAdjs = userAdjs.filter((a) => a.status === "APPROVED");
        const adjPay = approvedAdjs.reduce((acc, a) => acc + a.amount, 0);
        return {
          user_id: s.user_id,
          full_name: s.full_name,
          duty: s.duty,
          duties: [s.duty],
          shifts_count: s.shifts,
          trips_count: s.trips,
          hours: s.hours,
          work_days: s.days,
          base_pay: basePay,
          bonus_pay: bonusPay,
          adjustment_pay: adjPay,
          estimated_pay: basePay + bonusPay + adjPay,
          missing_rate: !pr,
          by_duty: [
            {
              duty: s.duty,
              shifts_count: s.shifts,
              trips_count: s.trips,
              hours: s.hours,
              work_days: s.days,
              base_pay: basePay,
              bonus_pay: bonusPay,
              missing_rate: !pr,
              bonuses,
              next_milestones: nextMilestones,
            },
          ],
          bonuses,
          next_milestones: nextMilestones,
          approved_adjustments: approvedAdjs,
          adjustments: userAdjs,
        };
      });
      const pending = monthAdjs.filter((a) => a.status === "PENDING");
      return {
        month,
        total_estimated_pay: items.reduce((acc, x) => acc + x.estimated_pay, 0),
        pending_adjustments_count: pending.length,
        missing_rate_duties: [...new Set(items.filter((x) => x.missing_rate).map((x) => x.duty))],
        pending_adjustments: pending,
        items,
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/ops-settings",
    roles: ["MANAGER:CENTER_OPS", "ADMIN", "MANAGER:COMPANY"],
    handle: () => ({ settings: mockOpsSettings }),
  },
  {
    method: "PUT",
    pattern: "/api/v1/admin/ops-settings",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ body }) => {
      const incoming = (body.settings as Record<string, string>) ?? {};
      if (Object.keys(incoming).length === 0) {
        fail(422, "VALIDATION_ERROR", "Cần ít nhất một khóa cấu hình.");
      }
      for (const [k, raw] of Object.entries(incoming)) {
        const range = OPS_SETTING_RANGES[k];
        if (!range) fail(422, "VALIDATION_ERROR", `Không hỗ trợ khóa ${k}.`);
        const iv = Number(String(raw).trim());
        if (!Number.isInteger(iv)) fail(422, "VALIDATION_ERROR", `${k} phải là số nguyên.`);
        if (iv < range[0] || iv > range[1]) fail(422, "VALIDATION_ERROR", `${k} phải nằm trong [${range[0]}, ${range[1]}].`);
        mockOpsSettings = { ...mockOpsSettings, [k]: String(iv) };
      }
      return { settings: { ...mockOpsSettings } };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/support-tickets",
    roles: ["IT", "MANAGER:COMPANY", "ADMIN"],
    handle: ({ state, auth, query }) => {
      const st = query.get("status");
      const cid = auth.has("ADMIN") ? query.get("company_id") : auth.user.company_id;
      const list = state.supportTickets
        .filter((t) => (!cid || t.company_id === cid) && (!st || t.status === st))
        .sort((a, b) => {
          const resDiff = Number(a.status === "RESOLVED") - Number(b.status === "RESOLVED");
          if (resDiff !== 0) return resDiff;
          const shiftDiff = Number(b.during_shift) - Number(a.during_shift);
          if (shiftDiff !== 0) return shiftDiff;
          return b.created_at.localeCompare(a.created_at);
        })
        .map((t) => serializeSupportTicket(state, t, false, auth));
      return { items: list, next_cursor: null };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/support-tickets",
    roles: ["MANAGER:COMPANY", "IT"],
    handle: ({ state, auth, body }) => {
      const isIt = auth.has("IT") && !auth.has("MANAGER:COMPANY");
      const forUserId = str(body.for_user_id) || null;
      if (isIt) {
        if (!forUserId) fail(422, "VALIDATION_ERROR", "IT đơn vị bắt buộc chọn nhân viên trong đơn vị.");
        if (forUserId === auth.user.id) fail(403, "SELF_ACTION_FORBIDDEN", "IT đơn vị không ghi nhận sự cố cho chính mình.");
      }
      const targetUid = forUserId ?? auth.user.id;
      const target = state.users.find((u) => u.id === targetUid);
      if (!target || !target.company_id || target.company_id !== auth.user.company_id) {
        notFound("Nhân viên");
      }
      if (isIt) {
        const hasStaff = target.roles.some((r) => r.role === "CREW" || r.role === "CASHIER");
        const hasOther = target.roles.some((r) => !["CREW", "CASHIER", "PASSENGER"].includes(r.role));
        if (!hasStaff || hasOther) {
          fail(403, "IT_ROLE_LIMIT", "IT đơn vị chỉ ghi nhận sự cố hộ nhân viên xe và thu ngân trong đơn vị.");
        }
      }
      const deviceId = str(body.device_id) || null;
      const device = deviceId ? state.devices.find((d) => d.id === deviceId && d.company_id === target.company_id) : null;
      if (deviceId && !device) notFound("Thiết bị");
      const during = state.shifts.some((s) => s.user_id === target.id && s.status === "OPEN");
      const item: SupportTicketItem = {
        id: `st-${Date.now()}-${state.supportTickets.length + 1}`,
        user_id: target.id,
        user_name: target.full_name,
        company_id: target.company_id,
        device_id: device?.id ?? null,
        device_name: device?.name ?? null,
        kind: (body.kind as SupportTicketItem["kind"]) ?? "DEVICE",
        description: str(body.description),
        during_shift: during,
        status: "OPEN",
        handled_by: null,
        handled_by_name: null,
        resolution: null,
        pending_phone: null,
        created_at: iso(),
        resolved_at: null,
        messages: [],
      };
      state.supportTickets.unshift(item);
      return created(serializeSupportTicket(state, item, auth.has("IT"), auth));
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/support-tickets/{id}",
    roles: ["IT", "MANAGER:COMPANY", "ADMIN"],
    handle: ({ state, params, auth }) => {
      const t = state.supportTickets.find((x) => x.id === params.id);
      if (!t || (!auth.has("ADMIN") && t.company_id !== auth.user.company_id)) notFound("Yêu cầu hỗ trợ");
      return serializeSupportTicket(state, t, auth.has("IT"), auth);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/support-tickets/{id}/messages",
    roles: ["IT", "MANAGER:COMPANY"],
    handle: ({ state, params, body, auth }) => {
      const t = state.supportTickets.find((x) => x.id === params.id);
      if (!t || t.company_id !== auth.user.company_id) notFound("Yêu cầu hỗ trợ");
      if (!isTicketParty(t, auth)) fail(403, "FORBIDDEN", "Chỉ IT đơn vị và người gửi trao đổi trong yêu cầu; Quản lý đơn vị nhắn được khi yêu cầu đang chờ quản lý.");
      if (t.status === "RESOLVED") fail(409, "INVALID_STATUS", "Yêu cầu đã xử lý xong.");
      const msgId = `msg-${Date.now()}`;
      const attachments = saveMockAttachments("SUPPORT_TICKET_MESSAGE", msgId, body.images_base64, t.id);
      (t.messages ??= []).push({
        id: msgId,
        author_name: auth.user.full_name,
        from_it: auth.has("IT"),
        body: String(body.body ?? ""),
        created_at: iso(),
        attachments,
      });
      return created(serializeSupportTicket(state, t, auth.has("IT"), auth));
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/support-tickets/{id}/actions",
    roles: ["IT"],
    handle: ({ state, auth, params, body }) => {
      const t = state.supportTickets.find((x) => x.id === params.id);
      if (!t || t.company_id !== auth.user.company_id) notFound("Yêu cầu hỗ trợ");
      if (t.status !== "IN_PROGRESS") fail(409, "INVALID_STATUS", "Nhận yêu cầu trước khi thao tác.");
      const targetUser = state.users.find((u) => u.id === t.user_id);
      const companyId = (auth.user.company_id ?? "comp-samco") as typeof state.devices[number]["company_id"];
      if (body.action === "SEND_RESET_LINK") {
        appendUnitAudit(state, {
          company_id: companyId,
          action: "USER_PASSWORD_RESET_LINK",
          entity: "users",
          actor_name: auth.user.full_name,
          target_name: targetUser?.full_name ?? t.user_name,
          reason: null,
          reference: t.id,
          roles_before: null,
          roles_after: null,
        });
      } else if (body.action === "UNLOCK") {
        if (!targetUser) notFound("Tài khoản");
        if (targetUser.status !== "LOCKED") fail(409, "USER_NOT_LOCKED", "Tài khoản không bị khóa.");
        targetUser.status = "ACTIVE";
        appendUnitAudit(state, {
          company_id: companyId,
          action: "USER_UNLOCK",
          entity: "users",
          actor_name: auth.user.full_name,
          target_name: targetUser.full_name,
          reason: str(body.reason) || `Yêu cầu hỗ trợ ${t.id}`,
          reference: t.id,
          roles_before: null,
          roles_after: null,
        });
      } else if (body.action === "APPROVE_DEVICE") {
        const dev = state.devices.find((d) => d.id === body.device_id && d.company_id === companyId);
        if (!dev) notFound("Thiết bị");
        if (dev.status !== "PENDING" && dev.status !== "REJECTED") {
          fail(409, "DEVICE_NOT_PENDING", "Máy không ở trạng thái chờ duyệt.");
        }
        dev.status = "ACTIVE";
        const customName = str(body.name);
        if (customName) dev.name = customName;
        else if (!dev.name) dev.name = dev.pairing_code ?? "POS";
        dev.pairing_code = null;
        if (t.device_id === dev.id) t.device_name = dev.name;
        appendUnitAudit(state, {
          company_id: companyId,
          action: "DEVICE_APPROVE",
          entity: "devices",
          actor_name: auth.user.full_name,
          target_name: dev.name,
          reason: null,
          reference: t.id,
          roles_before: null,
          roles_after: null,
        });
      } else if (body.action === "REVOKE_DEVICE") {
        const reason = str(body.reason);
        if (!reason) fail(400, "REASON_REQUIRED", "Phải ghi lý do thu hồi máy.");
        const dev = state.devices.find((d) => d.id === body.device_id && d.company_id === companyId);
        if (!dev) notFound("Thiết bị");
        if (dev.status === "REVOKED") fail(409, "DEVICE_ALREADY_REVOKED", "Máy đã thu hồi.");
        dev.status = "REVOKED";
        dev.decision_note = reason;
        appendUnitAudit(state, {
          company_id: companyId,
          action: "DEVICE_REVOKE",
          entity: "devices",
          actor_name: auth.user.full_name,
          target_name: dev.name ?? dev.pairing_code,
          reason,
          reference: t.id,
          roles_before: null,
          roles_after: null,
        });
      }
      return serializeSupportTicket(state, t, true, auth);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/support-tickets/{id}/update",
    roles: ["IT", "MANAGER:COMPANY"],
    handle: ({ state, auth, params, body }) => {
      const t = state.supportTickets.find((x) => x.id === params.id);
      if (!t || t.company_id !== auth.user.company_id) notFound("Yêu cầu hỗ trợ");
      const nextStatus = (body.status as SupportTicketItem["status"]) ?? "RESOLVED";
      const resolution = str(body.resolution);
      if (nextStatus === "RESOLVED" && !resolution) {
        fail(422, "VALIDATION_ERROR", "Bắt buộc ghi cách xử lý khi hoàn tất.");
      }
      if (t.status === "RESOLVED") fail(409, "INVALID_STATUS", "Yêu cầu đã xử lý xong.");
      const target = state.users.find((u) => u.id === t.user_id);
      if (nextStatus === "WAITING_MANAGER") {
        const rawPhone = str(body.new_phone);
        if (!rawPhone) fail(422, "VALIDATION_ERROR", "Chỉ chuyển Quản lý khi đổi số điện thoại; nhập số mới trước.");
        const normalized = requireValidPhone(rawPhone);
        if (target) {
          if (target.roles.some((r) => !["CREW", "CASHIER", "PASSENGER"].includes(r.role))) {
            fail(403, "IT_ROLE_LIMIT", "IT đơn vị chỉ đổi số cho nhân viên xe và thu ngân.");
          }
          if (target.pending_phone) {
            fail(409, "PHONE_CHANGE_EXISTS", "Tài khoản đang có đề nghị đổi số chờ xác nhận.");
          }
          if (state.users.some((u) => u.phone === normalized)) {
            fail(409, "PHONE_EXISTS", "Số điện thoại đã được đăng ký.");
          }
          target.pending_phone = { phone: normalized, by: auth.user.full_name ?? "", by_id: auth.user.id, at: iso() };
        }
        t.pending_phone = maskPhone(normalized);
      } else if (t.status === "WAITING_MANAGER" && (target?.pending_phone || t.pending_phone)) {
        if (nextStatus !== "RESOLVED") {
          fail(409, "PHONE_CHANGE_PENDING", "Quản lý đơn vị phải xác nhận hoặc từ chối đổi số trước.");
        }
        if (auth.has("IT") && !auth.has("MANAGER:COMPANY")) {
          fail(403, "FORBIDDEN", "Đổi số điện thoại phải được Quản lý đơn vị xác nhận.");
        }
        if (target?.pending_phone) {
          target.phone = target.pending_phone.phone;
          target.pending_phone = null;
        }
        t.pending_phone = null;
      }
      t.status = nextStatus;
      t.handled_by = auth.user.id;
      t.handled_by_name = auth.user.full_name;
      if (resolution) t.resolution = resolution;
      if (t.status === "RESOLVED") t.resolved_at = iso();
      return serializeSupportTicket(state, t, auth.has("IT"), auth);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/company-documents",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ body }) => {
      const raw = String(body.document_base64 ?? "").trim();
      if (!raw || raw.length < 16) fail(422, "VALIDATION_ERROR", "Ảnh giấy phép không hợp lệ.");
      const key = `company_licenses/mock-${Date.now()}.png`;
      return created({ document_key: key, media_type: "image/png" });
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/companies/{id}/license-document",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: ({ params }) => {
      const c = mockCompaniesBe10.find((x) => x.id === params.id);
      if (!c || !c.license_document_url?.startsWith("company_licenses/")) notFound("Bản chụp giấy phép");
      return new Reply("PNG", 200, "image/png");
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/companies/{id}",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: ({ params }) => {
      const c = mockCompaniesBe10.find((x) => x.id === params.id);
      if (!c) notFound("Đơn vị vận tải");
      const activeRoutes = c.contracts.reduce((n, ct) => n + ct.routes.length, 0);
      const reasons: string[] = [];
      if (activeRoutes > 0) reasons.push(`Còn ${activeRoutes} tuyến đang có hợp đồng khai thác`);
      return {
        ...c,
        has_license_document: Boolean(c.license_document_url?.startsWith("company_licenses/")),
        active_routes_count: activeRoutes,
        open_shifts_count: c.status === "ACTIVE" ? 2 : 0,
        termination_blockers: {
          can_terminate: reasons.length === 0,
          active_routes: activeRoutes,
          unreconciled_shifts: 0,
          pending_events: 0,
          reasons,
        },
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/companies/{id}/suspend",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params, body }) => {
      const c = mockCompaniesBe10.find((x) => x.id === params.id);
      if (!c) notFound("Đơn vị vận tải");
      if (!String(body.reason ?? "").trim()) fail(422, "VALIDATION_ERROR", "Bắt buộc ghi lý do tạm ngừng.");
      c.status = "SUSPENDED";
      c.status_reason = String(body.reason);
      return c;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/companies/{id}/contracts",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: ({ params }) => {
      const c = mockCompaniesBe10.find((x) => x.id === params.id);
      if (!c) notFound("Đơn vị vận tải");
      return { items: c.contracts };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/vehicles",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN", "IT"],
    handle: ({ query }) => {
      const st = query.get("status");
      return { items: mockVehicles.filter((v) => !st || v.status === st) };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/vehicles",
    roles: ["MANAGER:COMPANY"],
    handle: ({ body }) => {
      const plate = String(body.plate ?? "").trim().toUpperCase();
      if (mockVehicles.some((v) => v.plate === plate)) fail(409, "PLATE_ALREADY_EXISTS", "Biển số đã tồn tại.");
      const v: VehicleItem = {
        id: `veh-${Date.now()}`,
        company_id: "comp-samco",
        plate,
        seats: Number(body.seats ?? 45),
        badge_no: String(body.badge_no ?? ""),
        badge_expires_on: String(body.badge_expires_on ?? "2028-12-31"),
        badge_expired: false,
        status: "ACTIVE",
        has_exit_reader: false,
      };
      mockVehicles.unshift(v);
      return created(v);
    },
  },
  {
    method: "PATCH",
    pattern: "/api/v1/admin/vehicles/{id}",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params, body }) => {
      const v = mockVehicles.find((x) => x.id === params.id);
      if (!v) notFound("Xe");
      if (body.status === "INACTIVE" && !String(body.reason ?? "").trim()) fail(422, "VALIDATION_ERROR", "Cần nhập lý do ngừng dùng xe.");
      if (body.seats != null) v.seats = Number(body.seats);
      if (body.badge_no != null) v.badge_no = String(body.badge_no);
      if (body.badge_expires_on != null) v.badge_expires_on = String(body.badge_expires_on);
      if (body.status != null) v.status = body.status as "ACTIVE" | "INACTIVE";
      return v;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/schedule-adherence/export",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: () => new Reply("PK mock schedule-adherence", 200, XLSX),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/schedule-adherence",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: ({ query }) => ({
      from_date: query.get("from_date") ?? "2026-12-01",
      to_date: query.get("to_date") ?? "2026-12-23",
      total_planned: 164,
      on_time: 145,
      late: 12,
      missed: 7,
      unscheduled: 2,
      adherence_pct: 95.7,
      by_route: [
        { route_id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn", planned: 120, on_time: 108, late: 8, missed: 4, unscheduled: 2 },
        { route_id: "route-019", ref: "19", name: "Bến Thành – Khu chế xuất Linh Trung", planned: 44, on_time: 37, late: 4, missed: 3, unscheduled: 0 },
      ],
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/offline-sync/export",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: () => new Reply("PK mock offline-sync", 200, XLSX),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/offline-sync",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: ({ query }) => ({
      from_date: query.get("from_date") ?? "2026-12-01",
      to_date: query.get("to_date") ?? "2026-12-23",
      total_scans: 4520,
      offline_scans: 182,
      offline_pct: 4.0,
      by_device: [{ device_id: "dev-pos-1", device_name: "POS-150-01", total_scans: 4520, offline_scans: 182, avg_delay_s: 34.5 }],
    }),
  },
];

export const mockCompaniesSummary: CompanySummaryBe10[] = mockCompaniesBe10.map((c) => ({
  id: c.id,
  name: c.name,
  business_code: c.business_code,
  address: c.address,
  legal_representative: c.legal_representative,
  license_no: c.license_no,
  license_issued_at: c.license_issued_at,
  license_issuer: c.license_issuer,
  status: c.status,
  status_reason: c.status_reason,
  active_routes_count: c.contracts.reduce((acc, ct) => acc + ct.routes.length, 0),
  vehicle_count: c.vehicle_count,
  readiness: c.status === "PENDING" ? c.readiness : null,
}));
