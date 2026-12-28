import { type Endpoint, notFound, page, vnDay } from "../core";
import { mockChangeRequests, mockMeta } from "./be08";

export const qaReportEndpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/fare-groups/{id}/versions",
    roles: ["ADMIN", "MANAGER:CENTER_OPS"],
    handle: ({ params }) => {
      const fg = mockMeta.fare_groups.find((f) => f.id === params.id) ?? notFound("Nhóm giá");
      return {
        fare_group_id: fg.id,
        name: fg.name,
        items: [
          {
            id: `${fg.id}-v2`,
            base_fare: fg.base_fare,
            valid_from: fg.valid_from ?? vnDay(-30),
            valid_to: null,
            status: "ACTIVE",
            stop_bands: fg.stop_bands,
          },
          {
            id: `${fg.id}-v1`,
            base_fare: Math.max(5000, fg.base_fare - 1000),
            valid_from: vnDay(-365),
            valid_to: vnDay(-31),
            status: "EXPIRED",
            stop_bands: fg.stop_bands.map((b) => ({ ...b, fare: Math.max(5000, b.fare - 1000) })),
          },
        ],
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/routes/{id}/versions",
    roles: ["ADMIN", "MANAGER:CENTER_OPS"],
    handle: ({ params }) => {
      const route = mockMeta.routes.find((r) => r.id === params.id) ?? notFound("Tuyến xe");
      return {
        route_id: route.id,
        ref: route.ref,
        name: route.name,
        items: [
          {
            id: `${route.id}-v2`,
            name: route.name,
            fare_group_id: route.fare_group_id,
            fare_group_name: route.fare_group_name,
            fare_mode: route.fare_mode,
            exit_methods: route.exit_methods,
            valid_from: route.valid_from ?? vnDay(-60),
            valid_to: null,
            status: "ACTIVE",
          },
          {
            id: `${route.id}-v1`,
            name: `${route.name} (phiên bản trước)`,
            fare_group_id: route.fare_group_id,
            fare_group_name: route.fare_group_name,
            fare_mode: route.fare_mode,
            exit_methods: route.exit_methods,
            valid_from: vnDay(-365),
            valid_to: vnDay(-61),
            status: "EXPIRED",
          },
        ],
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/change-notices",
    roles: ["ADMIN", "MANAGER:CENTER_OPS"],
    handle: ({ query }) => {
      const kind = query.get("kind");
      const items = mockChangeRequests
        .filter(
          (cr) =>
            cr.status === "APPROVED" &&
            (!kind || cr.kind === kind) &&
            ["FARE", "POLICY", "ROUTE", "COMPANY"].includes(cr.kind),
        )
        .map((cr) => ({
          change_request_id: cr.id,
          kind: cr.kind,
          target_key: cr.target_key,
          reason: cr.reason,
          decision_no: cr.decision_no,
          effective_from: cr.effective_from,
          status: cr.status,
          notice: null,
          reminded_at: null,
          reviewed_at: cr.reviewed_at,
          reviewed_by_name: cr.reviewed_by_name,
          notification_count: 12,
          last_sent_at: cr.reviewed_at,
        }));
      return page(items, query);
    },
  },
];
