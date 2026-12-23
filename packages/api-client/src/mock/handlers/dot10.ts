import type { StaffAppAbsenceItem, StaffPayrollResponse, StaffShiftItem, StaffTicketItem, StaffTripItem } from "../../types/dot10";
import { created, fail, notFound, type Endpoint } from "../core";

const mockShifts: StaffShiftItem[] = [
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
  },
];

const mockAbsences: StaffAppAbsenceItem[] = [];
const mockTickets: StaffTicketItem[] = [];

export const dot10Endpoints: Endpoint[] = [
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
    handle: ({ query }): { month: string; items: StaffTripItem[] } => ({
      month: query.get("month") ?? "2026-12",
      items: [],
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/payroll",
    roles: ["CREW", "CASHIER"],
    handle: ({ query }): StaffPayrollResponse => ({
      month: query.get("month") ?? "2026-12",
      disclaimer: "Tạm tính, số chính thức theo bảng lương của đơn vị.",
      total_estimated_pay: 330_000,
      items: [
        {
          assignment_id: "st-shift-1",
          work_date: "2026-12-23",
          role: "CREW",
          duty: "ATTENDANT",
          unit: "TRIP",
          rate: 55_000,
          trips_count: 6,
          hours: 8,
          amount: 330_000,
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
