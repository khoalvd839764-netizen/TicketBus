import type { CreateFeedbackRequest, StaffServiceFeedback } from "../../types";
import { created, fail, notFound, type Endpoint } from "../core";

const rows: StaffServiceFeedback[] = [
  {
    id: "fb-1",
    number: 1,
    kind: "LOST_ITEM",
    route: { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn" },
    company_name: "SaigonBus",
    vehicle_plate: null,
    occurred_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
    description: "Để quên túi vải trên xe.",
    status: "OPEN",
    reply: null,
    replied_at: null,
    created_at: new Date().toISOString(),
    passenger_name: "N. An",
    phone_masked: "*******201",
  },
];

export function listOpenMockFeedback(companyId?: string | null): StaffServiceFeedback[] {
  return rows.filter((r) => {
    if (r.status !== "OPEN") return false;
    if (!companyId) return true;
    const isSamco = r.company_name.toUpperCase().includes("SAIGONBUS");
    return companyId === "comp-samco" ? isSamco : !isSamco;
  });
}

export function listAllMockFeedback(): StaffServiceFeedback[] {
  return rows;
}

export const feedbackEndpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/passenger/feedback",
    roles: ["PASSENGER"],
    handle: () => ({ items: rows, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/feedback",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = body as unknown as CreateFeedbackRequest;
      const row: StaffServiceFeedback = {
        ...rows[0],
        id: `fb-${rows.length + 1}`,
        number: rows.length + 1,
        kind: b.kind,
        vehicle_plate: b.vehicle_plate ?? null,
        occurred_at: b.occurred_at,
        description: b.description,
        status: "OPEN",
        reply: null,
        replied_at: null,
        created_at: new Date().toISOString(),
      };
      rows.unshift(row);
      return created(row);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/feedback",
    roles: ["MANAGER:COMPANY", "MANAGER:CENTER_CARE"],
    handle: ({ query }) => {
      const status = query.get("status");
      return { items: rows.filter((r) => !status || r.status === status), next_cursor: null };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/feedback/{id}/reply",
    roles: ["MANAGER:COMPANY"],
    handle: ({ params, body }) => {
      const row = rows.find((r) => r.id === params.id) ?? notFound("Phản ánh");
      if (row.status !== "OPEN") fail(409, "INVALID_STATUS", "Phản ánh này đã được trả lời.");
      Object.assign(row, { status: "ANSWERED", reply: String(body.reply), replied_at: new Date().toISOString() });
      return row;
    },
  },
];
