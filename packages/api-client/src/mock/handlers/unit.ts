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
  { method: "POST", pattern: "/api/v1/pos/device-status", roles: ["CREW"], handle: () => ({ status: "ok" }) },
];
