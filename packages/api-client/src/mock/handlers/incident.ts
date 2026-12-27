import type { Incident, RaiseIncidentRequest, UpdateIncidentRequest } from "../../types";
import { fail, vnAt, type Endpoint } from "../core";

const mockIncidents = new Map<string, Incident>();
const incidentCompany = new Map<string, string>();
const MANAGERS = ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"];
const VIEWERS = [...MANAGERS, "ADMIN"];

// Seed 1 SOS đang mở của SAMCO để bảng Cần xử lý và màn SOS có sẵn dữ liệu.
mockIncidents.set("sos-seed-samco-1", {
  id: "sos-seed-samco-1",
  kind: "BREAKDOWN",
  status: "NEW",
  false_alarm: false,
  pressed_at: vnAt(0, "07:45"),
  received_at: vnAt(0, "07:45"),
  route_ref: "150",
  vehicle_plate: "51B-15001",
  user_name: "Nguyễn Minh Quân",
  lat: 10.7721,
  lng: 106.6983,
  acked_at: null,
  acked_by_name: null,
  resolved_at: null,
  resolution_note: null,
  escalated: false,
  resolved_by_name: null,
  company_name: "Công ty TNHH MTV Xe khách Sài Gòn (SAMCO)",
});
incidentCompany.set("sos-seed-samco-1", "comp-samco");

const found = (id: string) => mockIncidents.get(id) ?? fail(404, "NOT_FOUND", "Không tìm thấy báo động.");

export function countOpenMockIncidents(): number {
  let count = 0;
  for (const row of mockIncidents.values()) {
    if (row.status !== "RESOLVED") count += 1;
  }
  return count;
}

export function listOpenMockIncidents(companyId?: string | null): Incident[] {
  const out: Incident[] = [];
  for (const row of mockIncidents.values()) {
    if (row.status === "RESOLVED") continue;
    if (companyId && incidentCompany.get(row.id) !== companyId) continue;
    out.push(row);
  }
  return out;
}

export const incidentEndpoints: Endpoint[] = [
  {
    method: "POST",
    pattern: "/api/v1/pos/incidents",
    roles: ["CREW"],
    handle: ({ body, auth }) => {
      const b = body as unknown as RaiseIncidentRequest;
      const now = new Date().toISOString();
      const row: Incident = mockIncidents.get(b.id) ?? {
        id: b.id, kind: b.kind ?? "UNSPECIFIED", status: "NEW", false_alarm: false, pressed_at: b.pressed_at, received_at: now,
        route_ref: "08", vehicle_plate: "51B-123.45", user_name: auth.user.full_name, lat: b.lat ?? null, lng: b.lng ?? null,
        acked_at: null, acked_by_name: null, resolved_at: null, resolution_note: null, escalated: false,
        resolved_by_name: null, company_name: "Đơn vị giả lập",
      };
      mockIncidents.set(row.id, row);
      if (auth.user.company_id) incidentCompany.set(row.id, auth.user.company_id);
      return row;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/incidents/{id}",
    roles: ["CREW"],
    handle: ({ params, body }) => Object.assign(found(params.id), body as unknown as UpdateIncidentRequest),
  },
  { method: "GET", pattern: "/api/v1/pos/incidents/{id}", roles: ["CREW"], handle: ({ params }) => found(params.id) },
  {
    method: "GET",
    pattern: "/api/v1/admin/incidents",
    roles: VIEWERS,
    handle: ({ auth }) => {
      const cid = auth.has("MANAGER:COMPANY") && !auth.has("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")
        ? auth.user.company_id
        : null;
      return { items: listOpenMockIncidents(cid) };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/incidents/history",
    roles: VIEWERS,
    handle: ({ auth, query }) => {
      const cid = auth.has("MANAGER:COMPANY") && !auth.has("ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE")
        ? auth.user.company_id
        : null;
      return {
        items: [...mockIncidents.values()]
          .reverse()
          .filter((i) => (!cid || incidentCompany.get(i.id) === cid) && (!query.get("kind") || i.kind === query.get("kind"))),
        next_cursor: null,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/incidents/{id}/ack",
    roles: MANAGERS,
    handle: ({ params, auth }) =>
      Object.assign(found(params.id), { status: "ACKNOWLEDGED", acked_at: new Date().toISOString(), acked_by_name: auth.user.full_name }),
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/incidents/{id}/resolve",
    roles: MANAGERS,
    handle: ({ params, body }) =>
      Object.assign(found(params.id), { status: "RESOLVED", resolved_by_name: "Quản lý giả lập", resolved_at: new Date().toISOString(), resolution_note: String(body.note ?? ""), ...(body.false_alarm ? { false_alarm: true } : {}) }),
  },
];
