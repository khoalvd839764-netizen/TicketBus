import type {
  StaffAbsencePreview,
  StaffAppAbsenceItem,
  StaffMe,
  StaffPayrollResponse,
  StaffScheduleItem,
  StaffTicketItem,
  StaffTripsResponse,
} from "../../types/dot10";
import { created, fail, notFound, type Endpoint } from "../core";

const mockShifts: StaffScheduleItem[] = [
  {
    id: "st-shift-1",
    work_date: "2026-12-23",
    role: "CREW",
    duty: "ATTENDANT",
    route_ref: "150",
    route_name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn",
    vehicle_plate: "51B-150.01",
    counter_location: null,
    start_at: "2026-12-23T05:30:00+07:00",
    end_at: "2026-12-23T13:30:00+07:00",
    status: "PUBLISHED",
    pos_holder: true,
    pos_holder_name: null,
    companions: [{ full_name: "Trần Văn Tài", duty: "DRIVER" }],
    planned_trips_count: 6,
    counter_device_name: null,
    handover_from: null,
    handover_to: null,
    is_new: false,
  },
];

/** Ca đang làm của lịch mẫu trong khoảng ngày (bỏ các trường riêng của lịch tuần). */
function mockAffected(from: string, to: string) {
  return mockShifts.filter((s) => s.work_date >= from && s.work_date <= to);
}

const mockAbsences: StaffAppAbsenceItem[] = [];
const mockTickets: StaffTicketItem[] = [];

export const dot10Endpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/staff/me",
    roles: ["CREW", "CASHIER"],
    handle: (): StaffMe => ({
      user_id: "st-user-1",
      username: "tiepvien01",
      full_name: "Nguyễn Văn Mẫu",
      phone_masked: "*******001",
      company_id: "st-company-1",
      company_name: "Đơn vị vận tải mẫu",
      roles: ["CREW"],
      open_shift: false,
      last_device: { id: "st-device-1", name: "POS-MAU", kind: "POS", used_at: new Date().toISOString() },
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/shifts",
    roles: ["CREW", "CASHIER"],
    handle: () => ({ week_start: "2026-12-21", week_end: "2026-12-27", items: mockShifts }),
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/trips",
    roles: ["CREW", "CASHIER"],
    handle: ({ query }): StaffTripsResponse => ({
      month: query.get("month") ?? "2026-12",
      items: [],
      planned_not_run: [],
      sync_pending_assignments: [],
      excluded_handover_trips: [],
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/payroll",
    roles: ["CREW", "CASHIER"],
    handle: ({ query }): StaffPayrollResponse => ({
      month: query.get("month") ?? "2026-12",
      disclaimer: "Tạm tính, số chính thức theo bảng lương của đơn vị.",
      base_pay: 330_000,
      bonus_pay: 0,
      adjustment_pay: 300_000,
      total_estimated_pay: 630_000,
      missing_rate_duties: [],
      bonuses: [],
      next_milestones: [
        {
          rule_id: "pbr-1",
          duty: "ATTENDANT",
          metric: "TRIPS",
          threshold: 200,
          amount: 4000,
          current: 6,
          remaining: 194,
        },
      ],
      adjustments: [
        {
          id: "padj-1",
          kind: "ALLOWANCE",
          amount: 300_000,
          reason: "Phụ cấp trực lễ tuyến 150",
          reviewed_at: "2026-12-23T09:00:00+07:00",
        },
      ],
      items: [
        {
          assignment_id: "st-shift-1",
          work_date: "2026-12-23",
          role: "CREW",
          duty: "ATTENDANT",
          unit: "TRIP",
          rate: 55_000,
          missing_rate: false,
          trips_count: 6,
          hours: 8,
          amount: 330_000,
          sync_pending: false,
          planned_trips_count: 6,
          route_ref: "150",
          counter_location: null,
          start_at: "2026-12-23T05:30:00+07:00",
          end_at: "2026-12-23T13:30:00+07:00",
          opened_at: "2026-12-23T05:30:00+07:00",
          closed_at: "2026-12-23T13:30:00+07:00",
        },
      ],
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/absences",
    roles: ["CREW", "CASHIER"],
    handle: () => ({ items: mockAbsences }),
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/absences/preview",
    roles: ["CREW", "CASHIER"],
    handle: ({ query }): StaffAbsencePreview => {
      const from = query.get("from_date") ?? "";
      const to = query.get("to_date") ?? "";
      if (!from || !to || to < from) fail(422, "VALIDATION_ERROR", "Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.");
      const overlap = mockAbsences.some(
        (a) => (a.status === "PENDING" || a.status === "APPROVED") && a.from_date <= to && a.to_date >= from,
      );
      return {
        from_date: from,
        to_date: to,
        affected_shifts: mockAffected(from, to),
        urgent: false,
        notice_hours: 24,
        hours_until_first_shift: null,
        blocked_code: overlap ? "ABSENCE_OVERLAP" : null,
        blocked_message: overlap ? "Đã có đơn xin nghỉ trùng ngày." : null,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/staff/absences",
    roles: ["CREW", "CASHIER"],
    handle: ({ body }) => {
      const item: StaffAppAbsenceItem = {
        id: `abs-mock-${Date.now()}`,
        from_date: String(body.from_date ?? "2026-12-28"),
        to_date: String(body.to_date ?? "2026-12-28"),
        kind: (body.kind as StaffAppAbsenceItem["kind"]) ?? "ANNUAL",
        reason: String(body.reason ?? ""),
        urgent: body.kind === "SICK",
        status: "PENDING",
        reject_reason: null,
        created_at: new Date().toISOString(),
        reviewed_at: null,
        affected_shifts: mockAffected(String(body.from_date ?? ""), String(body.to_date ?? "")),
      };
      mockAbsences.unshift(item);
      return created(item);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/staff/absences/{id}/withdraw",
    roles: ["CREW", "CASHIER"],
    handle: ({ params }) => {
      const a = mockAbsences.find((x) => x.id === params.id);
      if (!a) notFound("Đơn xin nghỉ");
      if (a.status === "APPROVED") fail(409, "CANNOT_WITHDRAW_APPROVED", "Không rút được đơn đã duyệt.");
      a.status = "CANCELLED";
      return a;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/support-tickets",
    roles: ["CREW", "CASHIER"],
    handle: () => ({ items: mockTickets }),
  },
  {
    method: "POST",
    pattern: "/api/v1/staff/support-tickets",
    roles: ["CREW", "CASHIER"],
    handle: ({ body }) => {
      const t: StaffTicketItem = {
        id: `tk-mock-${Date.now()}`,
        kind: (body.kind as StaffTicketItem["kind"]) ?? "DEVICE",
        device_id: body.device_id ? String(body.device_id) : null,
        device_name: body.device_id ? "POS-MAU" : null,
        handled_by_name: null,
        description: String(body.description ?? ""),
        during_shift: false,
        status: "OPEN",
        resolution: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      };
      mockTickets.unshift(t);
      return created(t);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/staff/support-tickets/{id}/notes",
    roles: ["CREW", "CASHIER"],
    handle: ({ params, body }) => {
      const t = mockTickets.find((x) => x.id === params.id);
      if (!t) notFound("Yêu cầu hỗ trợ");
      if (t.status === "RESOLVED") fail(409, "INVALID_STATUS", "Yêu cầu đã xử lý xong.");
      (t.messages ??= []).push({
        id: `msg-${Date.now()}`,
        author_name: null,
        from_it: false,
        body: String(body.note ?? ""),
        created_at: new Date().toISOString(),
      });
      return t;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/staff/support-tickets/{id}/reopen",
    roles: ["CREW", "CASHIER"],
    handle: ({ params }) => {
      const t = mockTickets.find((x) => x.id === params.id);
      if (!t) notFound("Yêu cầu hỗ trợ");
      t.status = "OPEN";
      t.resolved_at = null;
      return t;
    },
  },
];
