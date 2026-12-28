import type {
  ChangeKind,
  ChangeRequestItem,
  CompanyChangeAction,
} from "@ticketbus/api-client";
import { passName, policyName, policyText } from "./policies";
import { formatShortDate, formatVnDate, isUuid, todayIsoLocal } from "./format";
import { reenabledMethods, routeFieldLabel, routeFieldText } from "./routes/routeChange";

export interface ComparisonRow {
  label: string;
  before: string;
  after: string;
  diff: string;
}

const EXEMPT_OVERDUE_KINDS = new Set<ChangeKind>(["REFUND", "COMPANY", "PAYEE"]);

export function formatDateVn(iso: string | null | undefined): string {
  if (!iso) return "Ngay khi duyệt";
  return formatVnDate(iso);
}

export function isOverdueChangeRequest(
  item: Pick<ChangeRequestItem, "kind" | "status" | "effective_from">,
  today = todayIsoLocal(),
): boolean {
  if (item.status !== "PENDING") return false;
  if (EXEMPT_OVERDUE_KINDS.has(item.kind)) return false;
  return !item.effective_from || item.effective_from <= today;
}

export function isSelfCreated(
  item: Pick<ChangeRequestItem, "created_by">,
  currentUserId: string | null | undefined,
): boolean {
  return Boolean(currentUserId && item.created_by === currentUserId);
}

export function canApproveChangeRequest(
  item: Pick<ChangeRequestItem, "kind" | "status" | "effective_from" | "created_by">,
  currentUserId: string | null | undefined,
  today = todayIsoLocal(),
): { ok: boolean; reason: string | null } {
  if (item.status !== "PENDING") {
    return { ok: false, reason: "Yêu cầu không còn ở trạng thái chờ duyệt." };
  }
  if (isSelfCreated(item, currentUserId)) {
    return { ok: false, reason: "Bạn không thể tự duyệt yêu cầu do chính mình soạn." };
  }
  if (isOverdueChangeRequest(item, today)) {
    return {
      ok: false,
      reason: "Đã quá ngày hiệu lực. Người soạn cần chọn ngày mới và gửi lại.",
    };
  }
  return { ok: true, reason: null };
}

export function companyChangeKind(
  item: Pick<ChangeRequestItem, "target_key" | "company_change">,
): CompanyChangeAction | null {
  if (item.company_change?.action) return item.company_change.action;
  const tkey = item.target_key;
  if (tkey.startsWith("route_transfer:")) return "ROUTE_TRANSFER";
  if (tkey.startsWith("company:new:")) return "NEW_COMPANY";
  const parts = tkey.split(":");
  if (parts.length === 3 && parts[0] === "company") {
    if (parts[2] === "contract") return "ADD_CONTRACT";
    if (parts[2] === "reopen") return "REOPEN";
    if (parts[2] === "terminate") return "TERMINATE";
  }
  return null;
}

export function awardTypeLabel(value: unknown): string {
  const s = String(value ?? "").trim().toUpperCase();
  if (s === "TENDER") return "Đấu thầu";
  if (s === "ORDER") return "Đặt hàng";
  return s || "—";
}

function routeDisplayText(route: { ref: string; name: string } | null | undefined, fallback?: string): string {
  if (route) return route.name ? `Tuyến ${route.ref} – ${route.name}` : `Tuyến ${route.ref}`;
  return fallback || "—";
}

function routesListText(
  routes: Array<{ id: string; ref: string; name: string }> | undefined,
  rawIds: unknown,
): string {
  if (routes && routes.length > 0) {
    return routes.map((r) => routeDisplayText(r)).join(", ");
  }
  if (Array.isArray(rawIds) && rawIds.length > 0) {
    return rawIds.map(String).join(", ");
  }
  return "—";
}

export function effectiveLabel(
  item: Pick<ChangeRequestItem, "kind" | "target_key" | "effective_from" | "after" | "company_change">,
): string {
  if (item.kind === "REFUND" || item.kind === "PAYEE") return "Ngay khi duyệt";
  if (item.kind === "COMPANY") {
    const action = companyChangeKind(item);
    const a = (item.after ?? {}) as Record<string, unknown>;
    if (action === "ROUTE_TRANSFER" && typeof a.handover_date === "string" && a.handover_date) {
      return `Bàn giao ${formatVnDate(a.handover_date)}`;
    }
    return "Ngay khi duyệt";
  }
  return item.effective_from ? formatVnDate(item.effective_from) : "Ngay khi duyệt";
}

export function approveButtonLabel(
  item: Pick<ChangeRequestItem, "kind" | "target_key" | "effective_from" | "after" | "company_change">,
): string {
  if (item.kind === "REFUND") return "Duyệt hoàn tiền (áp dụng ngay)";
  if (item.kind === "PAYEE") return "Duyệt (áp dụng ngay)";
  if (item.kind === "COMPANY") {
    const action = companyChangeKind(item);
    const a = (item.after ?? {}) as Record<string, unknown>;
    if (action === "ROUTE_TRANSFER" && typeof a.handover_date === "string" && a.handover_date) {
      return `Duyệt, bàn giao từ ${formatShortDate(a.handover_date)}`;
    }
    return "Duyệt (áp dụng ngay)";
  }
  return item.effective_from
    ? `Duyệt, áp dụng từ ${formatShortDate(item.effective_from)}`
    : "Duyệt (áp dụng ngay)";
}

export type RouteLookup =
  | Record<string, { ref: string; name?: string | null }>
  | Map<string, { ref: string; name?: string | null }>;

function lookupRoute(
  routeId: string,
  routeLookup?: RouteLookup,
): { ref: string; name?: string | null } | null {
  if (!routeLookup || !routeId) return null;
  if (routeLookup instanceof Map) return routeLookup.get(routeId) ?? null;
  return routeLookup[routeId] ?? null;
}

function summarizeRouteChanges(after: Record<string, unknown> | null): string {
  if (!after) return "";
  const keys = Object.keys(after).filter((k) => k !== "subsidized" && k !== "ref");
  if (keys.length === 0) return "";
  return keys.map((k) => routeFieldLabel(k)).join(", ");
}

export function summarizeChangeTitle(r: ChangeRequestItem, routeLookup?: RouteLookup): string {
  if (r.kind === "PAYEE") return "Đổi tài khoản nhận tiền";
  if (r.kind === "REFUND") {
    const amt = Number((r.after as { refund_amount?: number } | null)?.refund_amount ?? 0);
    return `Hoàn tiền khiếu nại ${amt > 0 ? `${amt.toLocaleString("vi-VN")}đ` : ""}`.trim();
  }
  if (r.kind === "FARE") {
    if (r.target_key.startsWith("pass_price:")) {
      const parts = r.target_key.split(":");
      const kind = String((r.after as { kind?: string } | null)?.kind ?? parts[1] ?? "").trim();
      const scope = parts[2] ?? "";
      const kindText = passName(kind);
      if (scope === "ALL") {
        return `Giá vé ${kindText}, mọi tuyến`;
      }
      const route = scope ? lookupRoute(scope, routeLookup) : null;
      if (route) {
        return `Giá vé ${kindText}, tuyến ${route.ref}`;
      }
      const fgName = String(
        (r.after as { fare_group_name?: string; name?: string } | null)?.fare_group_name ??
          (r.before as { fare_group_name?: string; name?: string } | null)?.fare_group_name ??
          (r.after as { name?: string } | null)?.name ??
          (r.before as { name?: string } | null)?.name ??
          "",
      ).trim();
      if (fgName) return `Giá vé ${kindText}, ${fgName}`;
      return `Giá vé ${kindText}`;
    }
    if (r.target_key === "time_bands") {
      return "Đổi khung giờ tính giá";
    }
    if (r.target_key.startsWith("fare_stop_bands:")) {
      const name = String(
        (r.after as { name?: string } | null)?.name ??
          (r.before as { name?: string } | null)?.name ??
          "",
      ).trim();
      return name ? `Đổi giá theo trạm: ${name}` : "Đổi giá theo trạm";
    }
    const rawName = String(
      (r.after as { name?: string } | null)?.name ??
        (r.before as { name?: string } | null)?.name ??
        "",
    ).trim();
    const fallback = isUuid(r.target_key.replace(/^fare_group:/, "")) ? "nhóm giá" : r.target_key;
    const name = rawName || fallback;
    return r.target_key.startsWith("fare_group:new:")
      ? `Thêm nhóm giá: ${name}`
      : `Đổi giá: ${name}`;
  }
  if (r.kind === "POLICY") {
    if (r.target_key === "policies:batch") return "Cập nhật nhiều chính sách";
    const key = String(
      (r.after as { key?: string } | null)?.key ?? r.target_key.replace(/^policy:/, ""),
    );
    return `Chính sách: ${policyName(key)}`;
  }
  if (r.kind === "ROUTE") {
    const afterObj = (r.after ?? null) as Record<string, unknown> | null;
    const beforeObj = (r.before ?? null) as Record<string, unknown> | null;
    const routeId = r.target_key.startsWith("route:") ? r.target_key.slice("route:".length) : "";
    const looked = routeId ? lookupRoute(routeId, routeLookup) : null;
    const ref = String(afterObj?.ref ?? beforeObj?.ref ?? looked?.ref ?? "").trim();
    const changeDesc = summarizeRouteChanges(afterObj);
    if (ref) {
      return changeDesc ? `Tuyến ${ref}: ${changeDesc}` : `Thay đổi tuyến ${ref}`;
    }
    const name = String(afterObj?.name ?? beforeObj?.name ?? looked?.name ?? "").trim();
    if (name) {
      return changeDesc ? `Tuyến ${name}: ${changeDesc}` : `Thay đổi tuyến ${name}`;
    }
    if (changeDesc) return `Tuyến: ${changeDesc}`;
    if (r.reason?.trim()) return r.reason.trim();
    return "Thay đổi tuyến";
  }
  if (r.kind === "COMPANY") {
    const action = companyChangeKind(r);
    const a = (r.after ?? {}) as Record<string, unknown>;
    const cc = r.company_change;
    if (action === "NEW_COMPANY") {
      const name = String(cc?.company?.name ?? a.name ?? a.business_code ?? "").trim();
      return name ? `Hồ sơ đơn vị mới: ${name}` : "Hồ sơ đơn vị mới";
    }
    if (action === "ADD_CONTRACT") {
      const name = String(cc?.company?.name ?? a.contract_no ?? "").trim();
      return name ? `Thêm hợp đồng: ${name}` : "Thêm hợp đồng";
    }
    if (action === "ROUTE_TRANSFER") {
      const routeId = r.target_key.replace(/^route_transfer:/, "");
      const ref = cc?.route?.ref ?? lookupRoute(routeId, routeLookup)?.ref;
      if (ref) return `Chuyển tuyến ${ref}`;
      return isUuid(routeId) ? "Chuyển giao tuyến" : `Chuyển giao tuyến: ${routeId}`;
    }
    if (action === "REOPEN") {
      const raw = r.target_key.split(":")[1] ?? "";
      const name = String(cc?.company?.name ?? (isUuid(raw) ? "" : raw)).trim();
      return name ? `Mở lại đơn vị: ${name}` : "Mở lại đơn vị";
    }
    if (action === "TERMINATE") {
      const raw = r.target_key.split(":")[1] ?? "";
      const name = String(cc?.company?.name ?? (isUuid(raw) ? "" : raw)).trim();
      return name ? `Chấm dứt đơn vị: ${name}` : "Chấm dứt đơn vị";
    }
  }
  if (r.reason?.trim()) return r.reason.trim();
  return isUuid(r.target_key) ? "Yêu cầu thay đổi" : r.target_key;
}

export function confirmApproveDescription(item: ChangeRequestItem): string {
  const title = summarizeChangeTitle(item);
  const reenabled = item.kind === "ROUTE" ? reenabledMethods(item.before, item.after) : [];
  const parts: string[] = [];

  if (item.kind === "REFUND") {
    parts.push(`${title}. Tiền sẽ được hoàn vào ví hành khách ngay sau khi duyệt (trừ vào nợ trước nếu có).`);
  } else if (item.kind === "PAYEE") {
    parts.push(`${title}. Tài khoản nhận tiền VietQR mới có hiệu lực ngay khi duyệt.`);
  } else if (item.kind === "COMPANY") {
    const action = companyChangeKind(item);
    const a = (item.after ?? {}) as Record<string, unknown>;
    const cc = item.company_change;
    if (action === "ROUTE_TRANSFER") {
      const fromName = cc?.from_company?.name ?? "đơn vị hiện tại";
      const toName = cc?.to_company?.name ?? String(a.to_company_id ?? "đơn vị nhận");
      const handover = typeof a.handover_date === "string" ? formatVnDate(a.handover_date) : "—";
      const endsOn = typeof a.ends_on === "string" ? formatVnDate(a.ends_on) : "—";
      parts.push(`${title} từ ${fromName} sang ${toName}. Ngày bàn giao ${handover}, hợp đồng mới đến ${endsOn}.`);
    } else if (action === "TERMINATE") {
      parts.push(`${title}. Khi duyệt sẽ khóa tài khoản quản lý/IT, thu hồi thiết bị và gỡ vai trò nhân viên ngay lập tức.`);
    } else if (action === "REOPEN") {
      parts.push(`${title}. Trạng thái đơn vị sẽ cập nhật ngay khi duyệt.`);
    } else if (action === "ADD_CONTRACT") {
      parts.push(`${title}. Hợp đồng và các tuyến được giao sẽ được ghi nhận ngay khi duyệt.`);
    } else if (action === "NEW_COMPANY") {
      parts.push(`${title}. Hồ sơ đơn vị (chờ kích hoạt) và hợp đồng ban đầu sẽ được tạo ngay khi duyệt.`);
    } else {
      parts.push(`${title}. Thay đổi có hiệu lực ngay khi duyệt.`);
    }
  } else {
    const eff = item.effective_from ? formatVnDate(item.effective_from) : "ngay khi duyệt";
    parts.push(`${title}. Hiệu lực từ ${eff}.`);
    if (reenabled.length > 0) {
      parts.push(`Lưu ý: bật lại ngay cách xác nhận xuống đang tắt khẩn cấp (${reenabled.join(", ")}).`);
    }
  }

  return parts.join(" ");
}

export function buildComparisonRows(item: ChangeRequestItem): ComparisonRow[] {
  const b = (item.before ?? {}) as Record<string, unknown>;
  const a = (item.after ?? {}) as Record<string, unknown>;

  if (item.kind === "REFUND") {
    const amt = Number(a.refund_amount ?? 0);
    const ref30 = Number(b.refunded_30d ?? 0);
    const lim = Number(b.limit ?? 100000);
    return [
      {
        label: `Khiếu nại #${String(a.complaint_number ?? item.complaint_id ?? "")}`,
        before: `${ref30.toLocaleString("vi-VN")}đ (đã hoàn 30 ngày)`,
        after: `${amt.toLocaleString("vi-VN")}đ (lần này)`,
        diff: `Ngưỡng ${lim.toLocaleString("vi-VN")}đ`,
      },
    ];
  }

  if (item.kind === "PAYEE") {
    const labels = {
      bank_bin: "Mã ngân hàng (BIN)",
      account_number: "Số tài khoản",
      account_name: "Chủ tài khoản",
    };
    return Object.entries(labels).map(([key, label]) => {
      const before = String(b[key] ?? "—");
      const after = String(a[key] ?? "—");
      return { label, before, after, diff: before === after ? "Không đổi" : "Thay đổi" };
    });
  }

  if (item.kind === "FARE" && item.target_key.startsWith("fare_stop_bands:")) {
    const bBands = Array.isArray(b.bands)
      ? (b.bands as Array<{ from_stops: number; to_stops: number | null; fare: number }>)
      : [];
    const aBands = Array.isArray(a.bands)
      ? (a.bands as Array<{ from_stops: number; to_stops: number | null; fare: number }>)
      : [];
    const maxLen = Math.max(bBands.length, aBands.length);
    const rows: ComparisonRow[] = [];
    for (let i = 0; i < maxLen; i++) {
      const bb = bBands[i];
      const aa = aBands[i];
      const lbl = aa
        ? aa.to_stops
          ? `${aa.from_stops} đến ${aa.to_stops} trạm`
          : `Trên ${aa.from_stops - 1} trạm`
        : bb
          ? bb.to_stops
            ? `${bb.from_stops} đến ${bb.to_stops} trạm`
            : `Trên ${bb.from_stops - 1} trạm`
          : `Bậc ${i + 1}`;
      const oldVal = bb ? Number(bb.fare) : 0;
      const newVal = aa ? Number(aa.fare) : 0;
      const d = newVal - oldVal;
      rows.push({
        label: lbl,
        before: bb ? `${oldVal.toLocaleString("vi-VN")}đ` : "—",
        after: aa ? `${newVal.toLocaleString("vi-VN")}đ` : "—",
        diff: d === 0 ? "Không đổi" : `${d > 0 ? "+" : ""}${d.toLocaleString("vi-VN")}đ`,
      });
    }
    return rows;
  }

  if (item.kind === "FARE" && item.target_key.startsWith("fare_group:new:")) {
    const bands = Array.isArray(a.bands)
      ? (a.bands as Array<{ from_stops: number; to_stops: number | null; fare: number }>)
      : [];
    const money = (v: unknown) => `${Number(v).toLocaleString("vi-VN")}đ`;
    return [
      { label: "Tên nhóm", before: "—", after: String(a.name), diff: "Nhóm mới" },
      { label: "Giá vé lượt", before: "—", after: money(a.base_fare), diff: "Mới" },
      ...bands.map((band) => ({
        label: band.to_stops
          ? `${band.from_stops} đến ${band.to_stops} trạm`
          : `Từ ${band.from_stops} trạm trở lên`,
        before: "—",
        after: money(band.fare),
        diff: "Mới",
      })),
    ];
  }

  if (item.kind === "FARE" && item.target_key.startsWith("fare_group:")) {
    const oldVal = Number(b.base_fare ?? 0);
    const newVal = Number(a.base_fare ?? 0);
    const d = newVal - oldVal;
    return [
      {
        label: String(b.name ?? a.name ?? "Giá cơ bản"),
        before: `${oldVal.toLocaleString("vi-VN")}đ`,
        after: `${newVal.toLocaleString("vi-VN")}đ`,
        diff: d === 0 ? "Không đổi" : `${d > 0 ? "+" : ""}${d.toLocaleString("vi-VN")}đ`,
      },
    ];
  }

  if (item.kind === "FARE" && item.target_key.startsWith("pass_price:")) {
    const oldVal = Number(b.price ?? 0);
    const newVal = Number(a.price ?? 0);
    const d = newVal - oldVal;
    return [
      {
        label: `Vé ${passName(String(a.kind ?? b.kind ?? ""))}`,
        before: `${oldVal.toLocaleString("vi-VN")}đ`,
        after: `${newVal.toLocaleString("vi-VN")}đ`,
        diff: d === 0 ? "Không đổi" : `${d > 0 ? "+" : ""}${d.toLocaleString("vi-VN")}đ`,
      },
    ];
  }

  if (item.kind === "POLICY") {
    if (item.target_key === "policies:batch") {
      const bp = (b.policies ?? {}) as Record<string, string>;
      const ap = (a.policies ?? {}) as Record<string, string>;
      return Object.keys(ap).map((k) => ({
        label: policyName(k),
        before: bp[k] == null ? "—" : policyText(k, String(bp[k])),
        after: ap[k] == null ? "—" : policyText(k, String(ap[k])),
        diff: bp[k] === ap[k] ? "Không đổi" : "Cập nhật",
      }));
    }
    return [
      {
        label: policyName(String(a.key ?? b.key ?? item.target_key.replace(/^policy:/, ""))),
        before: b.value == null ? "—" : policyText(String(a.key ?? b.key), String(b.value)),
        after: a.value == null ? "—" : policyText(String(a.key ?? b.key), String(a.value)),
        diff: b.value === a.value ? "Không đổi" : "Cập nhật",
      },
    ];
  }

  if (item.kind === "ROUTE") {
    // Trường không có trong `after` là giữ nguyên, không liệt kê
    return Object.keys(a).map((k) => {
      const before = routeFieldText(k, b[k]);
      const after = routeFieldText(k, a[k]);
      return {
        label: routeFieldLabel(k),
        before,
        after,
        diff: before === after ? "Không đổi" : "Thay đổi",
      };
    });
  }

  if (item.kind === "COMPANY") {
    const action = companyChangeKind(item);
    const cc = item.company_change;

    if (action === "ROUTE_TRANSFER") {
      const routeFallback = item.target_key.slice("route_transfer:".length);
      const routeText = routeDisplayText(cc?.route, routeFallback);
      const fromText = cc?.from_company?.name ?? "Chưa rõ đơn vị cũ";
      const toText = cc?.to_company?.name ?? String(a.to_company_id ?? "—");
      const rows: ComparisonRow[] = [
        { label: "Tuyến xe", before: routeText, after: routeText, diff: "Giữ nguyên" },
        { label: "Đơn vị khai thác", before: fromText, after: toText, diff: "Chuyển giao" },
        {
          label: "Ngày bàn giao",
          before: "—",
          after: formatVnDate(typeof a.handover_date === "string" ? a.handover_date : null),
          diff: "Bàn giao",
        },
        {
          label: "Hạn hợp đồng mới",
          before: "—",
          after: formatVnDate(typeof a.ends_on === "string" ? a.ends_on : null),
          diff: "Hợp đồng",
        },
      ];
      if (a.contract_no) {
        rows.push({
          label: "Số hợp đồng mới",
          before: "—",
          after: String(a.contract_no),
          diff: "Mới",
        });
      }
      if (a.award_type) {
        rows.push({
          label: "Hình thức",
          before: "—",
          after: awardTypeLabel(a.award_type),
          diff: "Mới",
        });
      }
      return rows;
    }

    if (action === "NEW_COMPANY") {
      const ct = (a.contract ?? {}) as Record<string, unknown>;
      const rows: ComparisonRow[] = [
        { label: "Tên đơn vị", before: "—", after: String(cc?.company?.name ?? a.name ?? "—"), diff: "Mới" },
      ];
      if (a.business_code) {
        rows.push({ label: "Mã số doanh nghiệp", before: "—", after: String(a.business_code), diff: "Mới" });
      }
      if (a.legal_representative) {
        rows.push({ label: "Người đại diện", before: "—", after: String(a.legal_representative), diff: "Mới" });
      }
      if (a.address) {
        rows.push({ label: "Địa chỉ", before: "—", after: String(a.address), diff: "Mới" });
      }
      if (a.license_no) {
        const issuer = a.license_issuer ? `, ${String(a.license_issuer)}` : "";
        const issuedAt = typeof a.license_issued_at === "string" ? `, cấp ${formatVnDate(a.license_issued_at)}` : "";
        rows.push({
          label: "Giấy phép vận tải",
          before: "—",
          after: `${String(a.license_no)}${issuer}${issuedAt}`,
          diff: "Mới",
        });
      }
      if (ct.contract_no) {
        const award = ct.award_type ? ` (${awardTypeLabel(ct.award_type)})` : "";
        rows.push({ label: "Số hợp đồng", before: "—", after: `${String(ct.contract_no)}${award}`, diff: "Hợp đồng" });
      }
      if (ct.starts_on || ct.ends_on) {
        rows.push({
          label: "Thời hạn hợp đồng",
          before: "—",
          after: `${formatVnDate(ct.starts_on as string | undefined)} → ${formatVnDate(ct.ends_on as string | undefined)}`,
          diff: "Hiệu lực",
        });
      }
      rows.push({
        label: "Tuyến được giao",
        before: "—",
        after: routesListText(cc?.routes, ct.route_ids),
        diff: "Giao tuyến",
      });
      return rows;
    }

    if (action === "ADD_CONTRACT") {
      const companyText = cc?.company?.name ?? item.target_key.split(":")[1] ?? "—";
      const rows: ComparisonRow[] = [
        { label: "Đơn vị vận tải", before: companyText, after: companyText, diff: "Giữ nguyên" },
      ];
      if (a.contract_no) {
        const award = a.award_type ? ` (${awardTypeLabel(a.award_type)})` : "";
        rows.push({ label: "Số hợp đồng", before: "—", after: `${String(a.contract_no)}${award}`, diff: "Mới" });
      }
      if (a.decision_no) {
        rows.push({ label: "Số quyết định", before: "—", after: String(a.decision_no), diff: "Mới" });
      }
      if (a.starts_on || a.ends_on) {
        rows.push({
          label: "Thời hạn hợp đồng",
          before: "—",
          after: `${formatVnDate(a.starts_on as string | undefined)} → ${formatVnDate(a.ends_on as string | undefined)}`,
          diff: "Hiệu lực",
        });
      }
      rows.push({
        label: "Tuyến được giao",
        before: "—",
        after: routesListText(cc?.routes, a.route_ids),
        diff: "Giao tuyến",
      });
      return rows;
    }

    if (action === "REOPEN") {
      const companyText = cc?.company?.name ?? item.target_key.split(":")[1] ?? "—";
      const rows: ComparisonRow[] = [
        { label: "Đơn vị vận tải", before: companyText, after: companyText, diff: "Giữ nguyên" },
        {
          label: "Trạng thái đơn vị",
          before: "Tạm ngừng",
          after: "Chờ kích hoạt / Hoạt động",
          diff: "Mở lại",
        },
      ];
      if (a.reason) {
        rows.push({ label: "Ghi chú", before: "—", after: String(a.reason), diff: "Thông tin" });
      }
      return rows;
    }

    if (action === "TERMINATE") {
      const companyText = cc?.company?.name ?? item.target_key.split(":")[1] ?? "—";
      const rows: ComparisonRow[] = [
        { label: "Đơn vị vận tải", before: companyText, after: companyText, diff: "Giữ nguyên" },
        {
          label: "Trạng thái đơn vị",
          before: "Đang hoạt động / Tạm ngừng",
          after: "Chấm dứt",
          diff: "Chấm dứt",
        },
        {
          label: "Tác động",
          before: "—",
          after: "Khóa tài khoản quản lý/IT, thu hồi thiết bị, gỡ vai trò nhân viên",
          diff: "Lưu ý",
        },
      ];
      if (a.reason) {
        rows.push({ label: "Lý do chấm dứt", before: "—", after: String(a.reason), diff: "Thông tin" });
      }
      return rows;
    }

    return [{ label: "Mục đơn vị", before: "—", after: String(a.name ?? item.target_key), diff: "Hồ sơ" }];
  }

  const keys = Array.from(new Set([...Object.keys(b), ...Object.keys(a)]));
  return keys
    .filter((k) => k !== "subsidized")
    .map((k) => ({
      label: k,
      before: b[k] == null ? "—" : String(b[k]),
      after: a[k] == null ? "—" : String(a[k]),
      diff: String(b[k] ?? "") === String(a[k] ?? "") ? "Không đổi" : "Thay đổi",
    }));
}
