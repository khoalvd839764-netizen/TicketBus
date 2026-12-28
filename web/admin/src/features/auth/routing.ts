import { CENTER_SCOPES, type CenterScope, type PrimaryRole } from "./roles";

export const AREA_OF: Record<PrimaryRole, string> = {
  ADMIN: "/admin",
  MANAGER_CENTER: "/center",
  MANAGER_COMPANY: "/company",
  IT: "/it",
};

const SHARED = ["/", "/login", "/forgot-password", "/session-confirm", "/wrong-company"];

/** So theo cả đoạn đường dẫn: "/administrator" không thuộc khu "/admin". */
const inArea = (pathname: string, area: string) =>
  pathname === area || pathname.startsWith(`${area}/`);

const stripQuery = (value: string) => value.split(/[?#]/, 1)[0] || "/";

export function canAccessPath(role: PrimaryRole, pathname: string): boolean {
  const clean = stripQuery(pathname);
  return SHARED.includes(clean) || inArea(clean, AREA_OF[role]);
}

export type PageName =
  | "admin-dashboard"
  | "admin-sos"
  | "admin-companies"
  | "admin-change-requests"
  | "admin-change-request-detail"
  | "admin-reports"
  | "admin-users"
  | "admin-user-form"
  | "admin-sessions"
  | "admin-audit-logs"
  | "it-staff"
  | "it-staff-form"
  | "it-offboard"
  | "it-devices"
  | "it-device-detail"
  | "it-devices-pending"
  | "it-vehicles"
  | "it-device-approve"
  | "it-device-revoke"
  | "it-sessions"
  | "it-support"
  | "it-audit-logs"
  | "company-dashboard"
  | "company-sos"
  | "company-dispatch"
  | "company-schedule"
  | "company-absences"
  | "company-payroll"
  | "company-vehicles"
  | "company-support"
  | "company-feedback"
  | "company-bank-deposits"
  | "center-feedback"
  | "company-staff"
  | "company-staff-detail"
  | "company-staff-lock"
  | "company-devices"
  | "company-device-detail"
  | "company-device-approve"
  | "company-device-revoke"
  | "company-shifts"
  | "company-shift-receive"
  | "company-shift-force-close"
  | "company-reports"
  | "center-dashboard"
  | "center-sos"
  | "center-routes"
  | "center-fares"
  | "center-payee"
  | "center-timetables"
  | "center-passengers"
  | "center-blocked"
  | "center-card-detail"
  | "center-concessions"
  | "center-ekyc"
  | "center-complaints"
  | "center-complaint-detail"
  | "center-review-flags"
  | "center-review-flag-detail"
  | "center-reports"
  | "center-audit-logs"
  | "center-requests"
  | "center-ops-settings"
  | "center-ops-referrals"
  | "center-staff"
  | "center-devices"
  | "center-device-detail"
  | "center-companies"
  | "center-company-detail";

export type Route =
  | { kind: "page"; page: PageName; id: string | null }
  | { kind: "redirect"; to: string }
  | { kind: "forbidden" }
  | { kind: "not-found" };

/** `:id` là một đoạn bất kỳ; dòng đứng trước được thử trước. */
const PAGES: Record<PrimaryRole, Array<[string, PageName]>> = {
  ADMIN: [
    ["/admin/dashboard", "admin-dashboard"],
    ["/admin/sos", "admin-sos"],
    ["/admin/companies", "admin-companies"],
    ["/admin/change-requests", "admin-change-requests"],
    ["/admin/change-requests/:id", "admin-change-request-detail"],
    ["/admin/reports", "admin-reports"],
    ["/admin/users", "admin-users"],
    ["/admin/users/new", "admin-user-form"],
    ["/admin/users/:id", "admin-user-form"],
    ["/admin/sessions", "admin-sessions"],
    ["/admin/audit-logs", "admin-audit-logs"],
  ],
  IT: [
    ["/it/staff", "it-staff"],
    ["/it/staff/new", "it-staff-form"],
    ["/it/staff/:id/offboard", "it-offboard"],
    ["/it/staff/:id", "it-staff-form"],
    ["/it/devices", "it-devices"],
    ["/it/vehicles", "it-vehicles"],
    ["/it/devices/pending", "it-devices-pending"],
    ["/it/devices/:id/approve", "it-device-approve"],
    ["/it/devices/:id/revoke", "it-device-revoke"],
    ["/it/devices/:id", "it-device-detail"],
    ["/it/sessions", "it-sessions"],
    ["/it/support", "it-support"],
    ["/it/audit-logs", "it-audit-logs"],
  ],
  MANAGER_COMPANY: [
    ["/company/dashboard", "company-dashboard"],
    ["/company/sos", "company-sos"],
    ["/company/dispatch", "company-dispatch"],
    ["/company/schedule", "company-schedule"],
    ["/company/absences", "company-absences"],
    ["/company/payroll", "company-payroll"],
    ["/company/vehicles", "company-vehicles"],
    ["/company/support", "company-support"],
    ["/company/feedback", "company-feedback"],
    ["/company/bank-deposits", "company-bank-deposits"],
    ["/company/staff", "company-staff"],
    ["/company/staff/:id/lock", "company-staff-lock"],
    ["/company/staff/:id", "company-staff-detail"],
    ["/company/devices", "company-devices"],
    ["/company/devices/:id/approve", "company-device-approve"],
    ["/company/devices/:id/revoke", "company-device-revoke"],
    ["/company/devices/:id", "company-device-detail"],
    ["/company/shifts", "company-shifts"],
    ["/company/shifts/force-close", "company-shift-force-close"],
    ["/company/shifts/:id/receive-cash", "company-shift-receive"],
    ["/company/reports", "company-reports"],
  ],
  MANAGER_CENTER: [
    ["/center/dashboard", "center-dashboard"],
    ["/center/sos", "center-sos"],
    ["/center/routes", "center-routes"],
    ["/center/fares", "center-fares"],
    ["/center/payee-account", "center-payee"],
    ["/center/timetables", "center-timetables"],
    ["/center/passengers", "center-passengers"],
    ["/center/blocked", "center-blocked"],
    ["/center/cards/:id", "center-card-detail"],
    ["/center/concessions", "center-concessions"],
    ["/center/ekyc", "center-ekyc"],
    ["/center/feedback", "center-feedback"],
    ["/center/complaints", "center-complaints"],
    ["/center/complaints/:id", "center-complaint-detail"],
    ["/center/review-flags", "center-review-flags"],
    ["/center/review-flags/:id", "center-review-flag-detail"],
    ["/center/reports", "center-reports"],
    ["/center/audit-logs", "center-audit-logs"],
    ["/center/requests", "center-requests"],
    ["/center/ops-settings", "center-ops-settings"],
    ["/center/ops-referrals", "center-ops-referrals"],
    ["/center/staff", "center-staff"],
    ["/center/devices", "center-devices"],
    ["/center/devices/:id", "center-device-detail"],
    ["/center/companies", "center-companies"],
    ["/center/companies/:id", "center-company-detail"],
  ],
};

/** Màn Trung tâm chỉ của một phạm vi; màn không ghi ở đây là việc chung. */
const CENTER_PAGE_SCOPE: Partial<Record<PageName, CenterScope>> = {
  "center-routes": "CENTER_OPS",
  "center-fares": "CENTER_OPS",
  "center-payee": "CENTER_OPS",
  "center-timetables": "CENTER_OPS",
  "center-ops-settings": "CENTER_OPS",
  "center-requests": "CENTER_OPS",
  "center-ops-referrals": "CENTER_OPS",
  "center-companies": "CENTER_OPS",
  "center-company-detail": "CENTER_OPS",
  "center-passengers": "CENTER_CARE",
  "center-blocked": "CENTER_CARE",
  "center-card-detail": "CENTER_CARE",
  "center-concessions": "CENTER_CARE",
  "center-ekyc": "CENTER_CARE",
  "center-complaints": "CENTER_CARE",
  "center-feedback": "CENTER_CARE",
  "center-complaint-detail": "CENTER_CARE",
  "center-review-flags": "CENTER_CARE",
  "center-review-flag-detail": "CENTER_CARE",
};

export function resolveRoute(
  role: PrimaryRole,
  pathname: string,
  defaultPath: string,
  scopes: CenterScope[] = CENTER_SCOPES,
): Route {
  const clean = stripQuery(pathname);
  const path = clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
  if (path === "/" || path === "/login" || path === "/forgot-password" || path === AREA_OF[role]) {
    return { kind: "redirect", to: defaultPath };
  }
  if (!canAccessPath(role, path)) {
    const otherArea = Object.values(AREA_OF).some((area) => inArea(path, area));
    return otherArea ? { kind: "forbidden" } : { kind: "not-found" };
  }
  const parts = path.split("/");
  for (const [pattern, page] of PAGES[role]) {
    const expected = pattern.split("/");
    if (expected.length !== parts.length) continue;
    if (!expected.every((seg, i) => (seg === ":id" ? parts[i] !== "" : seg === parts[i]))) continue;
    const needed = CENTER_PAGE_SCOPE[page];
    if (needed && !scopes.includes(needed)) return { kind: "forbidden" };
    const at = expected.indexOf(":id");
    return { kind: "page", page, id: at < 0 ? null : safeDecode(parts[at]) };
  }
  return { kind: "not-found" };
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
