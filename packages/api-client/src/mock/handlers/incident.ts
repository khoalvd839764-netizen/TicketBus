import type { Incident, RaiseIncidentRequest, UpdateIncidentRequest } from "../../types";
import { fail, type Endpoint } from "../core";

const mockIncidents = new Map<string, Incident>();
const MANAGERS = ["MANAGER:COMPANY", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"];
const VIEWERS = [...MANAGERS, "ADMIN"];

const found = (id: string) => mockIncidents.get(id) ?? fail(404, "NOT_FOUND", "Không tìm thấy báo động.");

export function countOpenMockIncidents(): number {
  let count = 0;
  for (const row of mockIncidents.values()) {
    if (row.status !== "RESOLVED") count += 1;
  }
  return count;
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
    handle: () => ({ items: [...mockIncidents.values()].filter((i) => i.status !== "RESOLVED") }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/incidents/history",
    roles: VIEWERS,
    handle: ({ query }) => ({
      items: [...mockIncidents.values()].reverse().filter((i) => !query.get("kind") || i.kind === query.get("kind")),
      next_cursor: null,
    }),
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
