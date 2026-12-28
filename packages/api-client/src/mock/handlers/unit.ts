import { page, type Endpoint } from "../core";

const GROUP_ENTITY: Record<string, string> = {
  account: "users",
  device: "devices",
  session: "sessions",
};

export const unitEndpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/unit-audit-logs",
    roles: ["IT"],
    handle: ({ state, auth, query }) => {
      const group = query.get("group");
      const from = query.get("from");
      const to = query.get("to");
      const entity = group ? GROUP_ENTITY[group] : undefined;
      const items = state.unitAuditLogs
        .filter((l) => l.company_id === auth.user.company_id)
        .filter((l) => !entity || l.entity === entity)
        .filter((l) => !from || l.at.slice(0, 10) >= from)
        .filter((l) => !to || l.at.slice(0, 10) <= to)
        .map(({ company_id: _cid, ...rest }) => rest);
      return page(items, query);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/device-status",
    roles: ["CREW"],
    handle: ({ state, body }) => {
      const target = state.devices.find((d) => d.kind === "POS" && d.status === "ACTIVE");
      if (target) {
        if (typeof body.app_version === "string") target.app_version = body.app_version;
        if (typeof body.battery_pct === "number") target.battery_pct = body.battery_pct;
        if (typeof body.pending_count === "number") target.pending_count = body.pending_count;
        if (typeof body.blacklist_version === "number") target.blacklist_version = body.blacklist_version;
        if (typeof body.device_time_ms === "number") target.clock_offset_ms = Date.now() - body.device_time_ms;
      }
      return { status: "ok" };
    },
  },
];
