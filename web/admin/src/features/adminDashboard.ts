import type { CrowdingLevel, ReportKind, RoleGrant } from "@ticketbus/api-client";
import type { BadgeTone } from "../components/Badge";

export type ReportTab =
  | Exclude<ReportKind, "offline">
  | "adherence"
  | "offline_sync"
  | "counter_collections"
  | "complaints"
  | "service_quality";

const ALL_REPORT_TABS: ReportTab[] = [
  "revenue",
  "debt",
  "reconciliation",
  "adherence",
  "offline_sync",
  "counter_collections",
  "complaints",
  "service_quality",
];

const COMPANY_REPORT_TABS: ReportTab[] = [
  "revenue",
  "debt",
  "reconciliation",
  "adherence",
  "offline_sync",
  "counter_collections",
];

const OPS_CENTER_TABS = new Set<ReportTab>([
  "revenue",
  "reconciliation",
  "adherence",
  "offline_sync",
  "service_quality",
]);

const CARE_CENTER_TABS = new Set<ReportTab>([
  "debt",
  "counter_collections",
  "complaints",
]);

const VALID_REPORT_TABS = new Set<ReportTab>(ALL_REPORT_TABS);

/** Hợp quyền tab báo cáo theo vai trò thực tế của người đang đăng nhập. */
export function allowedReportTabs(
  mode: "admin" | "center" | "company",
  roles?: RoleGrant[],
): ReportTab[] {
  if (mode === "admin") return [...ALL_REPORT_TABS];
  if (mode === "company") return [...COMPANY_REPORT_TABS];
  const grants = roles ?? [];
  const hasAdmin = grants.some((r) => r.role === "ADMIN");
  if (hasAdmin) return [...ALL_REPORT_TABS];
  const hasOps = grants.some((r) => r.role === "MANAGER" && r.scope === "CENTER_OPS");
  const hasCare = grants.some((r) => r.role === "MANAGER" && r.scope === "CENTER_CARE");
  const allowed = new Set<ReportTab>();
  if (hasOps) for (const t of OPS_CENTER_TABS) allowed.add(t);
  if (hasCare) for (const t of CARE_CENTER_TABS) allowed.add(t);
  return ALL_REPORT_TABS.filter((t) => allowed.has(t));
}

/** Phần trăm thay đổi thu qua ví cùng giờ; trả null khi mẫu số <= 0. */
export function walletComparePercent(walletToday: number, walletPrevWeek: number): number | null {
  if (!Number.isFinite(walletPrevWeek) || walletPrevWeek <= 0) return null;
  return Math.round(((walletToday - walletPrevWeek) / walletPrevWeek) * 100);
}

export const CROWDING_META: Record<CrowdingLevel, { label: string; tone: BadgeTone }> = {
  LOW: { label: "Vắng", tone: "tot" },
  MEDIUM: { label: "Vừa", tone: "cho" },
  HIGH: { label: "Đông", tone: "xau" },
  UNKNOWN: { label: "Chưa có dữ liệu", tone: "trung-tinh" },
};

export function parseReportQuery(
  search: string,
  mode: "admin" | "center" | "company",
): { tab: ReportTab; group: "company" | "route" } {
  const params = new URLSearchParams(search.startsWith("?") ? search : search ? `?${search}` : "");
  const rawTab = params.get("tab") ?? "";
  const tab: ReportTab = VALID_REPORT_TABS.has(rawTab as ReportTab)
    ? (rawTab as ReportTab)
    : "revenue";
  const rawGroup = params.get("group");
  const group: "company" | "route" =
    mode === "company"
      ? "route"
      : rawGroup === "route" || rawGroup === "company"
        ? rawGroup
        : "company";
  return { tab, group };
}

export function resolveReportQuery(
  search: string,
  mode: "admin" | "center" | "company",
  roles?: RoleGrant[],
): { tab: ReportTab; group: "company" | "route"; allowed: ReportTab[]; forbidden: boolean } {
  const allowed = allowedReportTabs(mode, roles);
  const params = new URLSearchParams(search.startsWith("?") ? search : search ? `?${search}` : "");
  const rawTab = params.get("tab") ?? "";
  const rawGroup = params.get("group");
  const group: "company" | "route" =
    mode === "company"
      ? "route"
      : rawGroup === "route" || rawGroup === "company"
        ? rawGroup
        : "company";
  if (rawTab && VALID_REPORT_TABS.has(rawTab as ReportTab)) {
    const tab = rawTab as ReportTab;
    return { tab, group, allowed, forbidden: !allowed.includes(tab) };
  }
  const fallback = allowed[0] ?? "revenue";
  return { tab: fallback, group, allowed, forbidden: allowed.length === 0 };
}

export function buildReportSearch(
  tab: ReportTab,
  group: "company" | "route",
  mode: "admin" | "center" | "company",
): string {
  const params = new URLSearchParams();
  params.set("tab", tab);
  if (mode !== "company" && (tab === "revenue" || tab === "debt" || tab === "reconciliation")) {
    params.set("group", group);
  }
  return `?${params.toString()}`;
}
