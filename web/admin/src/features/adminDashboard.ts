import type { CrowdingLevel, ReportKind } from "@ticketbus/api-client";
import type { BadgeTone } from "../components/Badge";

export type ReportTab =
  | Exclude<ReportKind, "offline">
  | "adherence"
  | "offline_sync"
  | "counter_collections";

const VALID_REPORT_TABS = new Set<ReportTab>([
  "revenue",
  "debt",
  "reconciliation",
  "adherence",
  "offline_sync",
  "counter_collections",
]);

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
