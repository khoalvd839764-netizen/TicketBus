import type {
  CompanyDetailBe10,
  CompanySummaryBe10,
  DispatchShiftItem,
  PayRateItem,
  StaffAbsenceItem,
  SupportTicketItem,
  TimetableItem,
  VehicleItem,
} from "../../types/dot8";
import { created, fail, iso, notFound, Reply, requireValidPhone, str, type Endpoint } from "../core";
import { appendUnitAudit, maskPhone, type MockState } from "../state";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const mockTimetables: TimetableItem[] = [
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

const mockDispatch: DispatchShiftItem[] = [
  {
    id: "disp-1",
    company_id: "comp-samco",
    user_id: "user-crew-1",
    user_name: "Nguyễn Minh Quân",
    role: "CREW",
    duty: "ATTENDANT",
    route: { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn" },
    vehicle_plate: "51B-15001",
    start_at: new Date(Date.now() - 3600_000).toISOString(),
    end_at: new Date(Date.now() + 5 * 3600_000).toISOString(),
    status: "PUBLISHED",
    shift_id: null,
    shift_status: null,
    planned_trips: 6,
    actual_trips: 0,
  },
];

const mockAbsences: StaffAbsenceItem[] = [
  {
    id: "abs-1",
    user_id: "user-crew-1",
    user_name: "Nguyễn Minh Quân",
    company_id: "comp-samco",
    from_date: "2026-12-26",
    to_date: "2026-12-27",
    kind: "SICK",
    reason: "Sốt cao, xin nghỉ 2 ngày",
    urgent: true,
    status: "PENDING",
    reject_reason: null,
    reviewed_by_name: null,
    created_at: new Date().toISOString(),
    reviewed_at: null,
  },
];

const mockPayRates: PayRateItem[] = [
  { id: "pr-1", company_id: "comp-samco", duty: "DRIVER", unit: "TRIP", rate: 80000, valid_from: "2026-01-01", valid_to: null },
  { id: "pr-2", company_id: "comp-samco", duty: "ATTENDANT", unit: "TRIP", rate: 55000, valid_from: "2026-01-01", valid_to: null },
  { id: "pr-3", company_id: "comp-samco", duty: "CASHIER", unit: "HOUR", rate: 45000, valid_from: "2026-01-01", valid_to: null },
];

function serializeSupportTicket(state: MockState, t: SupportTicketItem, includeItDetails: boolean): SupportTicketItem {
  const user = state.users.find((u) => u.id === t.user_id);
  const linkedDevice = t.device_id ? state.devices.find((d) => d.id === t.device_id) : null;
  const base: SupportTicketItem = {
    ...t,
    user_name: user?.full_name ?? t.user_name,
    device_name: linkedDevice?.name ?? t.device_name,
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

const mockVehicles: VehicleItem[] = [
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
    name: "Công ty TNHH MTV Xe khách Sài Gòn (SAMCO)",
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
        contract_no: "HD-2026/01-SAMCO",
        award_type: "TENDER",
        decision_no: "QĐ-01/2026/UBND",
        starts_on: "2026-01-01",
        ends_on: "2028-12-31",
        document_url: null,
        routes: [
          { route_id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn", valid_from: "2026-01-01", valid_to: "2028-12-31" },
        ],
      },
    ],
  },
  {
    id: "comp-htx",
    name: "Hợp tác xã Vận tải 19/5",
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
];

let mockOpsSettings: Record<string, string> = {
  MAX_WORK_HOURS_DAY: "10",
  MIN_REST_HOURS: "10",
  LEAVE_NOTICE_HOURS: "24",
  TRIP_MATCH_MINUTES: "30",
};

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
      const item: TimetableItem = {
        id: `tt-${Date.now()}`,
        route_id: String(body.route_id ?? "route-150"),
        route_ref: "150",
        route_name: "Tuyến mẫu",
        direction: (body.direction as "OUT" | "BACK") ?? "OUT",
        day_type: (body.day_type as TimetableItem["day_type"]) ?? "WEEKDAY",
        mode: (body.mode as "HEADWAY" | "LIST") ?? "HEADWAY",
        headway_rules: (body.headway_rules as Record<string, unknown>) ?? {},
        valid_from: String(body.valid_from ?? "2027-01-01"),
        valid_to: null,
        trips_count: 12,
      };
      mockTimetables.unshift(item);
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
    method: "POST",
    pattern: "/api/v1/admin/assignments/generate-shifts",
    roles: ["MANAGER:COMPANY"],
    handle: ({ body }) => {
      const n = Number(body.num_vehicles ?? 2);
      const items = Array.from({ length: n }, (_, i) => ({
        id: `gen-${Date.now()}-${i}`,
        vehicle_plate: `51B-GEN0${i + 1}`,
        user_id: null,
        start_at: new Date().toISOString(),
        end_at: new Date(Date.now() + 8 * 3600_000).toISOString(),
        status: "DRAFT",
        planned_trip_count: 6,
      }));
      return created({ idempotent: false, warnings: [], items });
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/assignments/{id}/trips",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params, body }) => ({
      shift_assignment_id: params.id,
      planned_trip_count: Array.isArray(body.planned_trip_ids) ? body.planned_trip_ids.length : 1,
    }),
  },
  {
    method: "PUT",
    pattern: "/api/v1/admin/assignments/{id}/assign",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params, body }) => {
      const row = mockDispatch.find((d) => d.id === params.id);
      if (row) {
        row.user_id = String(body.user_id ?? "");
        row.status = "PUBLISHED";
      }
      return {
        id: params.id,
        user_id: String(body.user_id ?? ""),
        vehicle_plate: body.vehicle_plate ?? row?.vehicle_plate ?? "51B-15001",
        start_at: row?.start_at ?? new Date().toISOString(),
        end_at: row?.end_at ?? new Date(Date.now() + 4 * 3600_000).toISOString(),
        status: "PUBLISHED",
        warnings: [],
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/dispatch/today",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ query }) => ({
      date: query.get("date") ?? new Date().toISOString().slice(0, 10),
      items: mockDispatch,
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/dispatch/{id}/mark-absent",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params }) => {
      const row = mockDispatch.find((d) => d.id === params.id);
      if (!row) notFound("Ca phân công");
      row.status = "NEEDS_REPLACEMENT";
      return {
        id: row.id,
        status: "NEEDS_REPLACEMENT",
        replacements: [{ id: "user-crew-2", full_name: "Trần Văn Bình", username: "nv.tuyen19" }],
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/dispatch/{id}/replacements",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params }) => ({
      assignment_id: params.id,
      items: [{ id: "user-crew-2", full_name: "Trần Văn Bình", username: "nv.tuyen19" }],
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/dispatch/{id}/replace",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params, body }) => {
      const row = mockDispatch.find((d) => d.id === params.id);
      if (!row) notFound("Ca phân công");
      row.user_id = String(body.user_id ?? "user-crew-2");
      row.user_name = "Trần Văn Bình";
      row.status = "PUBLISHED";
      return {
        id: row.id,
        user_id: row.user_id,
        vehicle_plate: row.vehicle_plate,
        start_at: row.start_at,
        end_at: row.end_at,
        status: "PUBLISHED",
        warnings: [],
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/absences",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ query }) => {
      const st = query.get("status");
      return {
        items: mockAbsences.filter((a) => !st || a.status === st),
        next_cursor: null,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/absences/{id}/review",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params, body }) => {
      const a = mockAbsences.find((x) => x.id === params.id);
      if (!a) notFound("Đơn xin nghỉ");
      const dec = String(body.decision ?? "APPROVED") as "APPROVED" | "REJECTED";
      if (dec === "REJECTED" && !String(body.reject_reason ?? "").trim()) {
        fail(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối.");
      }
      a.status = dec;
      a.reject_reason = dec === "REJECTED" ? String(body.reject_reason) : null;
      a.reviewed_at = new Date().toISOString();
      return { id: a.id, status: a.status, affected_shifts: dec === "APPROVED" ? 1 : 0 };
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
      mockPayRates.unshift(item);
      return created(item);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/payroll/preview",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ query }) => ({
      month: query.get("month") ?? "2026-12",
      total_estimated_pay: 6600000,
      items: [
        { user_id: "user-crew-1", full_name: "Nguyễn Minh Quân", duty: "ATTENDANT", shifts_count: 20, trips_count: 120, hours: 160, estimated_pay: 6600000 },
      ],
    }),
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
    roles: ["MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ body }) => {
      mockOpsSettings = { ...mockOpsSettings, ...((body.settings as Record<string, string>) ?? {}) };
      return { settings: mockOpsSettings };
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
        .map((t) => serializeSupportTicket(state, t, false));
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
      return created(serializeSupportTicket(state, item, auth.has("IT")));
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/support-tickets/{id}",
    roles: ["IT", "MANAGER:COMPANY", "ADMIN"],
    handle: ({ state, params, auth }) => {
      const t = state.supportTickets.find((x) => x.id === params.id);
      if (!t || (!auth.has("ADMIN") && t.company_id !== auth.user.company_id)) notFound("Yêu cầu hỗ trợ");
      return serializeSupportTicket(state, t, auth.has("IT"));
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/support-tickets/{id}/messages",
    roles: ["IT", "MANAGER:COMPANY"],
    handle: ({ state, params, body, auth }) => {
      const t = state.supportTickets.find((x) => x.id === params.id);
      if (!t || t.company_id !== auth.user.company_id) notFound("Yêu cầu hỗ trợ");
      if (t.status === "RESOLVED") fail(409, "INVALID_STATUS", "Yêu cầu đã xử lý xong.");
      (t.messages ??= []).push({
        id: `msg-${Date.now()}`,
        author_name: auth.user.full_name,
        from_it: auth.has("IT"),
        body: String(body.body ?? ""),
        created_at: iso(),
      });
      return created(serializeSupportTicket(state, t, auth.has("IT")));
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
      return serializeSupportTicket(state, t, true);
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
      return serializeSupportTicket(state, t, auth.has("IT"));
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/companies/{id}",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:COMPANY"],
    handle: ({ params }) => {
      const c = mockCompaniesBe10.find((x) => x.id === params.id);
      if (!c) notFound("Đơn vị vận tải");
      return c;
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
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"],
    handle: () => new Reply("PK mock schedule-adherence", 200, XLSX),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/schedule-adherence",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"],
    handle: ({ query }) => ({
      from_date: query.get("from_date") ?? "2026-12-01",
      to_date: query.get("to_date") ?? "2026-12-23",
      total_planned: 120,
      on_time: 108,
      late: 8,
      missed: 4,
      unscheduled: 2,
      adherence_pct: 96.7,
      by_route: [
        { route_id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn", planned: 120, on_time: 108, late: 8, missed: 4, unscheduled: 2 },
      ],
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/offline-sync/export",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"],
    handle: () => new Reply("PK mock offline-sync", 200, XLSX),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/offline-sync",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"],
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
