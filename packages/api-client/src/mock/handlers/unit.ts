import type { Endpoint } from "../core";

export const unitEndpoints: Endpoint[] = [
  { method: "GET", pattern: "/api/v1/admin/unit-audit-logs", roles: ["IT"], handle: () => ({ items: [], next_cursor: null }) },
  { method: "POST", pattern: "/api/v1/pos/device-status", roles: ["CREW"], handle: () => ({ status: "ok" }) },
];
