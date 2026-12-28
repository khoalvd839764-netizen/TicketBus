import type {
  AdminComplaintDetail,
  AdminComplaintSummary,
  AuditLogItem,
  ChangeRequestItem,
  ChangeRequestMeta,
  CompanyChangeDisplay,
  CreateChangeRequestPayload,
  OpsReferralItem,
  OpsReferralKind,
  ResolveComplaintPayload,
  UpdateChangeRequestPayload,
} from "../../types/be08";
import { created, fail, iso, now, type Endpoint } from "../core";
import { COMPANY_NAMES, companyIdFor } from "../routes";

export const mockMeta: ChangeRequestMeta = {
  today: "2026-12-23",
  fare_groups: [
    {
      id: "fg-noi-thanh",
      name: "Nội thành TP.HCM",
      base_fare: 7000,
      valid_from: "2026-07-01",
      stop_bands: [
        { from_stops: 1, to_stops: 5, fare: 5000 },
        { from_stops: 6, to_stops: 12, fare: 7000 },
        { from_stops: 13, to_stops: 20, fare: 10000 },
        { from_stops: 21, to_stops: null, fare: 15000 },
      ],
    },
  ],
  policies: [
    { key: "STUDENT_PERCENT", value: "50", valid_from: "2026-01-01" },
    { key: "ELDERLY_FARE", value: "0", valid_from: "2026-01-01" },
    { key: "ELDERLY_MIN_AGE", value: "60", valid_from: "2026-01-01" },
    { key: "INFANT_MAX_AGE", value: "6", valid_from: "2026-01-01" },
    { key: "CHILD_MAX_AGE", value: "16", valid_from: "2026-01-01" },
    { key: "CHILD_FARE", value: "3000", valid_from: "2026-01-01" },
    { key: "CAP_DAY_ENABLED", value: "1", valid_from: "2026-01-01" },
    { key: "CAP_DAY_RIDES", value: "3", valid_from: "2026-01-01" },
    { key: "CAP_WEEK_ENABLED", value: "1", valid_from: "2026-01-01" },
    { key: "CAP_WEEK_RIDES", value: "15", valid_from: "2026-01-01" },
    { key: "TRANSFER_MINUTES", value: "45", valid_from: "2026-01-01" },
    { key: "REFUND_APPROVAL_LIMIT", value: "100000", valid_from: "2026-01-01" },
    { key: "EXIT_METHODS", value: "APP,READER", valid_from: "2026-01-01" },
  ],
  pass_prices: [
    { id: "pp-day", kind: "DAY", fare_group_id: null, fare_group_name: null, price: 25000, valid_from: "2026-01-01" },
    { id: "pp-week", kind: "WEEK", fare_group_id: null, fare_group_name: null, price: 120000, valid_from: "2026-01-01" },
    { id: "pp-mr", kind: "MONTH_ROUTE", fare_group_id: "fg-noi-thanh", fare_group_name: "Nội thành TP.HCM", price: 180000, valid_from: "2026-01-01" },
    { id: "pp-ma", kind: "MONTH_ALL", fare_group_id: null, fare_group_name: null, price: 320000, valid_from: "2026-01-01" },
  ],
  time_bands: [
    { start_time: "09:00", end_time: "16:00", discount_percent: 20 },
    { start_time: "20:00", end_time: "23:00", discount_percent: 20 },
  ],
  routes: [
    { id: "route-001", ref: "01", name: "Bến Thành – Bến xe Chợ Lớn", subsidized: true, fare_group_id: "fg-noi-thanh", fare_group_name: "Nội thành TP.HCM", fare_mode: "FLAT", exit_methods: null, exit_methods_suspended: null, valid_from: "2026-01-01" },
    { id: "route-019", ref: "19", name: "Bến Thành – Khu chế xuất Linh Trung", subsidized: true, fare_group_id: "fg-noi-thanh", fare_group_name: "Nội thành TP.HCM", fare_mode: "FLAT", exit_methods: null, exit_methods_suspended: null, valid_from: "2026-01-01" },
    { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Bến xe Miền Đông mới", subsidized: true, fare_group_id: "fg-noi-thanh", fare_group_name: "Nội thành TP.HCM", fare_mode: "STOP_COUNT", exit_methods: "APP,READER", exit_methods_suspended: null, valid_from: "2026-01-01" },
  ],
  pending: [],
};

export const mockChangeRequests: ChangeRequestItem[] = [
  {
    id: "cr-mock-1",
    kind: "FARE",
    complaint_id: null,
    company_id: null,
    target_key: "fare_group:fg-noi-thanh",
    before: { fare_group_id: "fg-noi-thanh", name: "Nội thành TP.HCM", base_fare: 7000 },
    after: { fare_group_id: "fg-noi-thanh", name: "Nội thành TP.HCM", base_fare: 8000, subsidized: true },
    reason: "Điều chỉnh giá theo quyết định năm mới của thành phố.",
    decision_no: "QĐ-123/2026/UBND",
    effective_from: "2027-01-01",
    created_by: "user-center-1",
    created_by_name: "Lê Minh Trung",
    reviewed_by: null,
    reviewed_by_name: null,
    status: "PENDING",
    reject_reason: null,
    created_at: "2026-12-22T09:00:00Z",
    reviewed_at: null,
    affected_routes: [
      { id: "route-001", ref: "01", name: "Bến Thành – Bến xe Chợ Lớn" },
      { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Bến xe Miền Đông mới" },
    ],
  },
  {
    id: "cr-mock-2",
    kind: "POLICY",
    complaint_id: null,
    company_id: null,
    target_key: "policy:CAP_DAY_RIDES",
    before: { key: "CAP_DAY_RIDES", value: "3" },
    after: { key: "CAP_DAY_RIDES", value: "4" },
    reason: "Điều chỉnh trần giá ngày cho khách đi nhiều chặng.",
    decision_no: null,
    effective_from: "2027-01-04",
    created_by: "user-center-1",
    created_by_name: "Lê Minh Trung",
    reviewed_by: null,
    reviewed_by_name: null,
    status: "PENDING",
    reject_reason: null,
    created_at: "2026-12-22T10:30:00Z",
    reviewed_at: null,
    affected_routes: [
      { id: "route-001", ref: "01", name: "Bến Thành – Bến xe Chợ Lớn" },
      { id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Bến xe Miền Đông mới" },
    ],
  },
  {
    id: "cr-mock-3",
    kind: "COMPANY",
    complaint_id: null,
    company_id: null,
    target_key: "route_transfer:route-150",
    before: { target_key: "route_transfer:route-150" },
    after: {
      to_company_id: "comp-htx",
      handover_date: "2027-01-15",
      ends_on: "2028-12-31",
      award_type: "ORDER",
      contract_no: "BG-20270115-150",
    },
    reason: "Bàn giao tuyến 150 sang CTCP Xe khách Phương Trang (FUTA Bus Lines) theo hợp đồng mới.",
    decision_no: "QĐ-205/2026/SGTVT",
    effective_from: null,
    created_by: "user-center-1",
    created_by_name: "Lê Minh Trung",
    reviewed_by: null,
    reviewed_by_name: null,
    status: "PENDING",
    reject_reason: null,
    created_at: "2026-12-23T08:00:00Z",
    reviewed_at: null,
    affected_routes: [],
  },
  {
    id: "cr-mock-rejected",
    kind: "FARE",
    complaint_id: null,
    company_id: null,
    target_key: "fare_group:fg-1",
    before: { base_fare: 7000 },
    after: { fare_group_id: "fg-1", name: "Nội thành chuẩn", base_fare: 9000, subsidized: true },
    reason: "Đề xuất điều chỉnh giá tuyến nội thành",
    decision_no: "QĐ-099/2026/UBND",
    effective_from: "2027-02-01",
    created_by: "user-center-ops",
    created_by_name: "Quản lý Khai thác",
    reviewed_by: "user-admin1",
    reviewed_by_name: "Quản trị Hệ thống 1",
    status: "REJECTED",
    reject_reason: "Cần đối chiếu lại số quyết định mới của UBND thành phố trước khi gửi duyệt.",
    created_at: iso(now() - 2 * 86400_000),
    reviewed_at: iso(now() - 86400_000),
    affected_routes: [{ id: "route-150", ref: "150", name: "Bến xe Chợ Lớn – Bến xe Miền Đông mới" }],
  },
];

const EXEMPT_OVERDUE_KINDS = new Set(["REFUND", "COMPANY", "PAYEE"]);

function mockCompanyRef(id: unknown): { id: string; name: string } | null {
  if (typeof id !== "string" || !id) return null;
  const name = (COMPANY_NAMES as Record<string, string>)[id];
  return name ? { id, name } : null;
}

function mockRouteRefs(ids: unknown): Array<{ id: string; ref: string; name: string }> {
  if (!Array.isArray(ids)) return [];
  const wanted = new Set(ids.map(String));
  return mockMeta.routes
    .filter((r) => wanted.has(r.id))
    .map((r) => ({ id: r.id, ref: r.ref, name: r.name }));
}

function buildMockCompanyChange(item: ChangeRequestItem): CompanyChangeDisplay | null {
  if (item.kind !== "COMPANY") return null;
  const tkey = item.target_key;
  const after = (item.after ?? {}) as Record<string, unknown>;
  if (tkey.startsWith("route_transfer:")) {
    const rid = tkey.slice("route_transfer:".length);
    const route = mockMeta.routes.find((r) => r.id === rid) ?? null;
    const fromId = route ? companyIdFor(route.ref) : null;
    return {
      action: "ROUTE_TRANSFER",
      route: route ? { id: route.id, ref: route.ref, name: route.name } : null,
      from_company: mockCompanyRef(fromId),
      to_company: mockCompanyRef(after.to_company_id),
    };
  }
  if (tkey.startsWith("company:new:")) {
    const ct = (after.contract ?? {}) as Record<string, unknown>;
    return {
      action: "NEW_COMPANY",
      company: after.name ? { id: null, name: String(after.name) } : null,
      routes: mockRouteRefs(ct.route_ids),
    };
  }
  const parts = tkey.split(":");
  if (parts.length === 3 && parts[0] === "company") {
    const comp = mockCompanyRef(parts[1]);
    if (parts[2] === "contract") {
      return { action: "ADD_CONTRACT", company: comp, routes: mockRouteRefs(after.route_ids) };
    }
    if (parts[2] === "reopen") return { action: "REOPEN", company: comp, routes: [] };
    if (parts[2] === "terminate") return { action: "TERMINATE", company: comp, routes: [] };
  }
  return null;
}

function enrichMockCr(item: ChangeRequestItem, includeAffected = false): ChangeRequestItem {
  const base: ChangeRequestItem = {
    ...item,
    ...(item.kind === "COMPANY" ? { company_change: buildMockCompanyChange(item) } : {}),
  };
  if (!includeAffected) {
    const copy = { ...base };
    delete copy.affected_routes;
    return copy;
  }
  return base;
}

export function summarizeMockPendingChanges(userId: string, today: string) {
  const pending = mockChangeRequests.filter((r) => r.status === "PENDING");
  let overdue = 0;
  let actionable = 0;
  let nearest: string | null = null;
  for (const r of pending) {
    const isExempt = EXEMPT_OVERDUE_KINDS.has(r.kind);
    const isOverdue = !isExempt && (!r.effective_from || r.effective_from <= today);
    if (isOverdue) overdue += 1;
    else if (r.created_by !== userId) actionable += 1;
    if (!isExempt && r.effective_from && r.effective_from > today) {
      if (nearest === null || r.effective_from < nearest) nearest = r.effective_from;
    }
  }
  return {
    total: pending.length,
    actionable,
    overdue,
    nearest_effective_from: nearest,
  };
}

const mockAuditLogs: AuditLogItem[] = [
  {
    id: "al-mock-1",
    actor_id: "user-center-1",
    actor_name: "Lê Minh Trung",
    action: "CHANGE_REQUEST_SUBMIT",
    entity: "CHANGE_REQUEST",
    entity_id: "cr-mock-1",
    before: { base_fare: 7000 },
    after: { base_fare: 8000 },
    reason: "Điều chỉnh giá theo QĐ-123/2026/UBND",
    reference: "QĐ-123/2026/UBND",
    at: "2026-12-22T09:00:00Z",
  },
  {
    id: "al-mock-2",
    actor_id: "user-center-1",
    actor_name: "Lê Minh Trung",
    action: "EXIT_METHOD_SUSPEND",
    entity: "ROUTE",
    entity_id: "route-150",
    before: { exit_methods_suspended: null },
    after: { exit_methods_suspended: "APP" },
    reason: "Tạm tắt GPS kiểm tra sai số trạm",
    reference: null,
    at: "2026-12-22T08:15:00Z",
  },
  {
    id: "al-mock-3",
    actor_id: "user-admin-1",
    actor_name: "Nguyễn Quản Trị",
    action: "ROLE_UPDATE",
    entity: "USER",
    entity_id: "user-center-1",
    before: { status: "ACTIVE" },
    after: { status: "ACTIVE" },
    reason: "Xác nhận quyền Quản lý Trung tâm",
    reference: null,
    at: "2026-12-21T16:40:00Z",
  },
];

const mockAdminComplaints: AdminComplaintDetail[] = [
  {
    id: "acomp-1",
    number: 1001,
    user_id: "user-pax-1",
    user_name: "Trần Thị Lan",
    user_phone_masked: "090****789",
    channel: "APP",
    reason: "NO_EXIT_REFUND",
    description: "Đã bấm xác nhận xuống tại Hàng Xanh nhưng chưa nhận tiền hoàn chênh.",
    status: "OPEN",
    reply: null,
    refund_amount: null,
    handled_by: null,
    handled_by_name: null,
    due_at: iso(now() - 3 * 3600_000),
    created_at: iso(now() - 51 * 3600_000),
    closed_at: null,
    scans: [
      {
        scan_log_id: "scan-150-1",
        scanned_at: iso(now() - 53 * 3600_000),
        method: "QR",
        route_id: "route-150",
        route_ref: "150",
        route_name: "Bến xe Chợ Lớn – Bến xe Miền Đông mới",
        direction: "OUT",
        stop_seq: 2,
        stop_name: "Bến xe Chợ Lớn",
        exit_stop_seq: 6,
        exit_stop_name: "Ngã tư Hàng Xanh",
        original_fare: 15000,
        original_rule: "STOP_COUNT_MAX",
        fare: 15000,
        fare_rule: "STOP_COUNT_MAX",
        complaint_refunded: 0,
        refundable: 15000,
        gps_check: "PHONE_ONLY",
        bus_distance_m: null,
        recalc_status: "OK",
        recalculated_fare: 7000,
        recalculated_rule: "STOP_COUNT",
        recalc_diff: 8000,
        recalc_note: null,
      },
    ],
    total_refundable: 15000,
    same_day_scans: [
      {
        scan_log_id: "scan-150-1",
        scanned_at: iso(now() - 53 * 3600_000),
        tap: "ON",
        method: "QR",
        route_ref: "150",
        fare: 15000,
        fare_rule: "STOP_COUNT_MAX",
        complaint_refunded: 0,
      },
    ],
    pos_events: [],
    refunded_30d: 0,
    refund_approval_limit: 100000,
    change_request: null,
  },
  {
    id: "acomp-2",
    number: 1002,
    user_id: "user-pax-ok",
    user_name: "Trần Gia Bảo",
    user_phone_masked: "091****001",
    channel: "APP",
    reason: "DOUBLE_CHARGE",
    description: "Quét thẻ NFC hai lần liên tiếp khi lên xe tuyến 08.",
    status: "OPEN",
    reply: null,
    refund_amount: null,
    handled_by: null,
    handled_by_name: null,
    due_at: iso(now() + 6 * 3600_000),
    created_at: iso(now() - 42 * 3600_000),
    closed_at: null,
    scans: [
      {
        scan_log_id: "scan-008-2",
        scanned_at: iso(now() - 43 * 3600_000),
        method: "NFC",
        route_id: "route-008",
        route_ref: "08",
        route_name: "Bến xe Quận 8 – Đại học Quốc gia",
        direction: "OUT",
        stop_seq: 1,
        stop_name: "Bến xe Quận 8",
        original_fare: 7000,
        original_rule: "BASE",
        fare: 7000,
        fare_rule: "BASE",
        complaint_refunded: 0,
        refundable: 7000,
        gps_check: "OK",
        bus_distance_m: 12,
        recalc_status: "OK",
        recalculated_fare: 7000,
        recalculated_rule: "BASE",
        recalc_diff: 0,
        recalc_note: null,
      },
    ],
    total_refundable: 7000,
    same_day_scans: [],
    pos_events: [],
    refunded_30d: 0,
    refund_approval_limit: 100000,
    change_request: null,
  },
  {
    id: "acomp-3",
    number: 1003,
    user_id: "user-pax-debt",
    user_name: "Huỳnh Thị Lan",
    user_phone_masked: "091****003",
    channel: "COUNTER",
    reason: "WRONG_FARE",
    description: "Bị trừ giá tối đa cho nhiều lượt liên tiếp trong tuần trước.",
    status: "OPEN",
    reply: null,
    refund_amount: null,
    handled_by: "user-center-care",
    handled_by_name: "Quản lý Vé và khách hàng",
    due_at: iso(now() + 20 * 3600_000),
    created_at: iso(now() - 28 * 3600_000),
    closed_at: null,
    admin_returned: true,
    admin_reject_reason: "Cần đối chiếu thêm trạm xuống trước khi hoàn 120.000đ.",
    scans: [
      {
        scan_log_id: "scan-150-3",
        scanned_at: iso(now() - 30 * 3600_000),
        method: "QR",
        route_id: "route-150",
        route_ref: "150",
        route_name: "Bến xe Chợ Lớn – Bến xe Miền Đông mới",
        direction: "BACK",
        stop_seq: 1,
        stop_name: "Bến xe Miền Đông mới",
        original_fare: 150000,
        original_rule: "STOP_COUNT_MAX",
        fare: 150000,
        fare_rule: "STOP_COUNT_MAX",
        complaint_refunded: 0,
        refundable: 150000,
        gps_check: "OK",
        bus_distance_m: 18,
        recalc_status: "UNAVAILABLE",
        recalculated_fare: null,
        recalculated_rule: null,
        recalc_diff: null,
        recalc_note: "Lượt này chưa ghi nhận trạm xuống nên không tự tính lại được.",
      },
    ],
    total_refundable: 150000,
    same_day_scans: [],
    pos_events: [],
    refunded_30d: 0,
    refund_approval_limit: 100000,
    change_request: null,
  },
  {
    id: "acomp-4",
    number: 1004,
    user_id: "user-pax-zero",
    user_name: "Nguyễn Thanh Tùng",
    user_phone_masked: "091****002",
    channel: "APP",
    reason: "WRONG_FARE",
    description: "Tuyến 19 tính sai bậc trạm đoạn qua Suối Tiên.",
    status: "OPEN",
    reply: null,
    refund_amount: null,
    handled_by: null,
    handled_by_name: null,
    due_at: iso(now() + 30 * 3600_000),
    created_at: iso(now() - 18 * 3600_000),
    closed_at: null,
    scans: [
      {
        scan_log_id: "scan-019-4",
        scanned_at: iso(now() - 19 * 3600_000),
        method: "QR",
        route_id: "route-019",
        route_ref: "19",
        route_name: "Bến xe Sài Gòn – Đại học Quốc gia",
        direction: "OUT",
        stop_seq: 3,
        stop_name: "Suối Tiên",
        original_fare: 10000,
        original_rule: "STOP_COUNT",
        fare: 10000,
        fare_rule: "STOP_COUNT",
        complaint_refunded: 0,
        refundable: 10000,
        gps_check: "OK",
        bus_distance_m: 10,
        recalc_status: "OK",
        recalculated_fare: 7000,
        recalculated_rule: "STOP_COUNT",
        recalc_diff: 3000,
        recalc_note: null,
      },
    ],
    total_refundable: 10000,
    same_day_scans: [],
    pos_events: [],
    refunded_30d: 0,
    refund_approval_limit: 100000,
    change_request: null,
  },
];

function summarizeComplaint(c: AdminComplaintDetail): AdminComplaintSummary {
  return {
    id: c.id,
    number: c.number,
    user_id: c.user_id,
    user_name: c.user_name,
    user_phone_masked: c.user_phone_masked,
    channel: c.channel,
    reason: c.reason,
    description: c.description,
    status: c.status,
    reply: c.reply,
    refund_amount: c.refund_amount,
    scan_count: c.scans.length,
    due_at: c.due_at,
    created_at: c.created_at,
    closed_at: c.closed_at,
    admin_returned: c.admin_returned ?? false,
    admin_reject_reason: c.admin_reject_reason ?? null,
  };
}

export function listMockChangeRequests(): ChangeRequestItem[] {
  return mockChangeRequests;
}

const mockOpsReferrals: OpsReferralItem[] = [
  {
    id: "ref-mock-1",
    complaint_number: 1004,
    route_id: "route-019",
    route_ref: "19",
    route_name: "Bến xe Sài Gòn – Đại học Quốc gia",
    kind: "STOP",
    note: "Đề nghị kiểm tra thứ tự trạm Suối Tiên chiều đi trên tuyến 19.",
    status: "OPEN",
    created_at: iso(now() - 4 * 3600_000),
    answer: null,
    answered_by_name: null,
    answered_at: null,
  },
];

export function listMockOpsReferrals(): OpsReferralItem[] {
  return mockOpsReferrals;
}

export function listMockAdminComplaints(): AdminComplaintDetail[] {
  return mockAdminComplaints;
}

export const be08Endpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/payee-account",
    roles: ["ADMIN", "MANAGER:CENTER_OPS"],
    handle: () => ({
      current: null,
      pending_request_id: mockChangeRequests.find((r) => r.kind === "PAYEE" && r.status === "PENDING")?.id ?? null,
      banks: [{ bin: "970436", name: "Vietcombank" }],
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/payee-account/preview",
    roles: ["ADMIN", "MANAGER:CENTER_OPS"],
    // Bản giả lập không dựng chuỗi VietQR thật
    handle: () => ({ qr_payload: "MOCK-VIETQR" }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/change-requests/meta",
    roles: ["ADMIN", "MANAGER:CENTER_OPS"],
    handle: () => ({
      ...mockMeta,
      pending: mockChangeRequests.filter((x) => x.status === "PENDING").map((x) => enrichMockCr(x)),
    }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/change-requests",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"],
    handle: ({ query }) => {
      const st = query.get("status");
      const kind = query.get("kind");
      const items = mockChangeRequests
        .filter((r) => (!st || r.status === st) && (!kind || r.kind === kind))
        .map((r) => enrichMockCr(r));
      return { items, next_cursor: null };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/change-requests",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ auth, body }) => {
      const b = body as unknown as CreateChangeRequestPayload;
      if (b.submit && mockChangeRequests.some((r) => r.status === "PENDING" && r.target_key === b.target_key)) {
        fail(409, "PENDING_CHANGE_EXISTS", `Mục ${b.target_key} đang có yêu cầu chờ duyệt.`);
      }
      if (b.kind === "FARE" && b.after?.subsidized !== false && !b.decision_no?.trim()) {
        fail(422, "DECISION_NO_REQUIRED", "Bắt buộc nhập số quyết định của thành phố.");
      }
      const item: ChangeRequestItem = {
        id: `cr-mock-${Date.now()}`,
        kind: b.kind,
        complaint_id: null,
        company_id: b.company_id ?? null,
        target_key: b.target_key,
        // Đủ để màn duyệt cho thấy việc bật lại cờ tắt khẩn cấp
        before:
          b.kind === "ROUTE"
            ? { exit_methods_suspended: mockMeta.routes.find((r) => `route:${r.id}` === b.target_key)?.exit_methods_suspended ?? null }
            : null,
        after: b.after,
        reason: b.reason,
        decision_no: b.decision_no ?? null,
        effective_from: b.effective_from ?? null,
        created_by: auth.user.id,
        created_by_name: auth.user.full_name,
        reviewed_by: null,
        reviewed_by_name: null,
        status: b.submit ? "PENDING" : "DRAFT",
        reject_reason: null,
        created_at: new Date().toISOString(),
        reviewed_at: null,
        affected_routes: [],
      };
      mockChangeRequests.unshift(item);
      return created(enrichMockCr(item, true));
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/change-requests/{id}",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"],
    handle: ({ params }) => {
      const item = mockChangeRequests.find((r) => r.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu thay đổi.");
      return enrichMockCr(item, true);
    },
  },
  {
    method: "PUT",
    pattern: "/api/v1/admin/change-requests/{id}",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params, body }) => {
      const item = mockChangeRequests.find((r) => r.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu thay đổi.");
      if (item.status !== "DRAFT") fail(409, "INVALID_STATUS", "Chỉ sửa được bản nháp.");
      const b = body as unknown as UpdateChangeRequestPayload;
      if (b.after) item.after = b.after;
      if (b.reason) item.reason = b.reason;
      if (b.decision_no !== undefined) item.decision_no = b.decision_no;
      if (b.effective_from !== undefined) item.effective_from = b.effective_from;
      return item;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/change-requests/{id}/submit",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params }) => {
      const item = mockChangeRequests.find((r) => r.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu thay đổi.");
      item.status = "PENDING";
      return item;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/change-requests/{id}/cancel",
    roles: ["MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"],
    handle: ({ params }) => {
      const item = mockChangeRequests.find((r) => r.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu thay đổi.");
      item.status = "CANCELLED";
      return item;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/change-requests/{id}/approve",
    roles: ["ADMIN"],
    handle: ({ auth, params }) => {
      const item = mockChangeRequests.find((r) => r.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu thay đổi.");
      if (item.created_by === auth.user.id) {
        fail(403, "SELF_APPROVAL_FORBIDDEN", "Người duyệt phải khác người soạn.");
      }
      if (item.status !== "PENDING") fail(409, "INVALID_STATUS", "Yêu cầu không ở trạng thái chờ duyệt.");
      // Như server: cờ tắt khẩn cấp đổi ngay khi duyệt, và chỉ khi yêu cầu có gửi
      const route = mockMeta.routes.find((r) => `route:${r.id}` === item.target_key);
      if (route && item.after && "exit_methods_suspended" in item.after) {
        route.exit_methods_suspended = String(item.after.exit_methods_suspended || "") || null;
      }
      item.status = "APPROVED";
      item.reviewed_by = auth.user.id;
      item.reviewed_by_name = auth.user.full_name;
      item.reviewed_at = new Date().toISOString();
      return enrichMockCr(item, true);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/change-requests/{id}/reject",
    roles: ["ADMIN"],
    handle: ({ auth, params, body }) => {
      const item = mockChangeRequests.find((r) => r.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu thay đổi.");
      if (item.created_by === auth.user.id) {
        fail(403, "SELF_APPROVAL_FORBIDDEN", "Người duyệt phải khác người soạn.");
      }
      const rr = String((body as { reject_reason?: string }).reject_reason ?? "").trim();
      if (!rr) fail(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối.");
      item.status = "REJECTED";
      item.reject_reason = rr;
      item.reviewed_by = auth.user.id;
      item.reviewed_by_name = auth.user.full_name;
      item.reviewed_at = new Date().toISOString();
      if (item.kind === "REFUND" && item.complaint_id) {
        const comp = mockAdminComplaints.find((x) => x.id === item.complaint_id);
        if (comp) {
          comp.status = "OPEN";
          comp.refund_amount = null;
          comp.closed_at = null;
          comp.admin_returned = true;
          comp.admin_reject_reason = rr;
          comp.change_request = {
            id: item.id,
            status: "REJECTED",
            reject_reason: rr,
            reviewed_at: item.reviewed_at,
            reviewed_by_name: item.reviewed_by_name,
            refund_amount: Number(item.after?.refund_amount ?? 0) || null,
          };
        }
      }
      return enrichMockCr(item, true);
    },
  },
  {
    method: "PUT",
    pattern: "/api/v1/admin/routes/{route_id}/exit-suspend",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ params, body }) => {
      const route = mockMeta.routes.find((r) => r.id === params.route_id);
      if (!route) fail(404, "NOT_FOUND", "Không tìm thấy tuyến.");
      const susp = ((body as { suspended?: string[] }).suspended ?? []).join(",") || null;
      route.exit_methods_suspended = susp;
      return { route_id: route.id, ref: route.ref, name: route.name, exit_methods_suspended: susp };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/audit-logs",
    roles: ["ADMIN", "MANAGER:CENTER_OPS", "MANAGER:CENTER_CARE"],
    handle: ({ query }) => {
      const ent = query.get("entity");
      const allowed = ent ? ent.split(",").map((x) => x.trim().toUpperCase()) : null;
      const items = mockAuditLogs.filter((l) => !allowed || allowed.includes(l.entity.toUpperCase()));
      return { items, next_cursor: null };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/complaints",
    roles: ["MANAGER:CENTER_CARE", "ADMIN"],
    handle: ({ query }) => {
      const st = query.get("status");
      const items = mockAdminComplaints.filter((c) => !st || c.status === st).map(summarizeComplaint);
      return { items, next_cursor: null };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/complaints/{id}",
    roles: ["MANAGER:CENTER_CARE", "ADMIN"],
    handle: ({ params }) => {
      const c = mockAdminComplaints.find((x) => x.id === params.id);
      if (!c) fail(404, "NOT_FOUND", "Không tìm thấy khiếu nại.");
      return c;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/complaints/{id}/resolve",
    roles: ["MANAGER:CENTER_CARE"],
    handle: ({ auth, params, body }) => {
      const c = mockAdminComplaints.find((x) => x.id === params.id);
      if (!c) fail(404, "NOT_FOUND", "Không tìm thấy khiếu nại.");
      const b = body as unknown as ResolveComplaintPayload;
      if (b.decision === "REJECTED") {
        if (!b.reply?.trim()) fail(422, "VALIDATION_ERROR", "Bắt buộc nhập lý do từ chối.");
        c.status = "REJECTED";
        c.reply = b.reply.trim();
        c.closed_at = new Date().toISOString();
      } else {
        const amt = Number(b.refund_amount ?? 0);
        if (amt <= 0 || amt > c.total_refundable) fail(422, "REFUND_EXCEEDS_REMAINING", "Số tiền hoàn vượt quá số còn thu.");
        c.refund_amount = amt;
        c.reply = b.reply ?? null;
        if (c.refunded_30d + amt > c.refund_approval_limit) {
          c.status = "WAITING_ADMIN";
          c.admin_returned = false;
          c.admin_reject_reason = null;
          const crId = `cr-ref-${Date.now()}`;
          c.change_request = { id: crId, status: "PENDING" };
          mockChangeRequests.unshift({
            id: crId,
            kind: "REFUND",
            complaint_id: c.id,
            company_id: null,
            target_key: `complaint:${c.id}`,
            before: { refunded_30d: c.refunded_30d, limit: c.refund_approval_limit },
            after: { complaint_id: c.id, complaint_number: c.number, refund_amount: amt },
            reason: b.reply ?? `Hoàn tiền khiếu nại #${c.number} vượt ngưỡng`,
            decision_no: null,
            effective_from: null,
            created_by: auth.user.id,
            created_by_name: auth.user.full_name,
            reviewed_by: null,
            reviewed_by_name: null,
            status: "PENDING",
            reject_reason: null,
            created_at: new Date().toISOString(),
            reviewed_at: null,
            affected_routes: [],
          });
        } else {
          c.status = "ACCEPTED";
          c.refunded_30d += amt;
          c.closed_at = new Date().toISOString();
        }
      }
      c.handled_by = auth.user.id;
      c.handled_by_name = auth.user.full_name;
      return c;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/complaints/{id}/referrals",
    roles: ["MANAGER:CENTER_CARE"],
    handle: ({ params, body }) => {
      const c = mockAdminComplaints.find((x) => x.id === params.id);
      if (!c) fail(404, "NOT_FOUND", "Không tìm thấy khiếu nại.");
      if (c.status !== "OPEN") fail(409, "INVALID_STATUS", "Chỉ chuyển Khai thác khi khiếu nại đang mở.");
      const b = body as { route_id?: string; kind?: OpsReferralKind; note?: string };
      const note = String(b.note ?? "").trim();
      if (!note) fail(422, "VALIDATION_ERROR", "Bắt buộc nhập ghi chú.");
      if (/\d{9,}/.test(note) || /\d(?:[ .-]?\d){8,}/.test(note)) {
        fail(422, "PERSONAL_DATA_NOT_ALLOWED", "Không ghi số điện thoại, CCCD hoặc dãy từ 9 chữ số.");
      }
      if ((c.referrals ?? []).some((r) => r.status === "OPEN")) {
        fail(409, "REFERRAL_EXISTS", "Khiếu nại đang có một lần chuyển Khai thác chờ trả lời.");
      }
      const route = mockMeta.routes.find((r) => r.id === b.route_id) ?? mockMeta.routes[0];
      const item: OpsReferralItem = {
        id: `ref-${Date.now()}`,
        complaint_number: c.number,
        route_id: route.id,
        route_ref: route.ref,
        route_name: route.name,
        kind: b.kind ?? "FARE",
        note,
        status: "OPEN",
        created_at: new Date().toISOString(),
        answer: null,
        answered_by_name: null,
        answered_at: null,
      };
      mockOpsReferrals.unshift(item);
      c.referrals = [item, ...(c.referrals ?? [])];
      return created(item);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/ops-referrals",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ query }) => {
      const st = query.get("status");
      const items = mockOpsReferrals.filter((r) => !st || r.status === st);
      return { items, next_cursor: null };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/ops-referrals/{id}/answer",
    roles: ["MANAGER:CENTER_OPS"],
    handle: ({ auth, params, body }) => {
      const item = mockOpsReferrals.find((x) => x.id === params.id);
      if (!item) fail(404, "NOT_FOUND", "Không tìm thấy yêu cầu chuyển Khai thác.");
      if (item.status !== "OPEN") fail(409, "INVALID_STATUS", "Yêu cầu này chỉ trả lời một lần.");
      const ans = String((body as { answer?: string }).answer ?? "").trim();
      if (!ans) fail(422, "VALIDATION_ERROR", "Bắt buộc nhập nội dung trả lời.");
      item.status = "ANSWERED";
      item.answer = ans;
      item.answered_by_name = auth.user.full_name;
      item.answered_at = new Date().toISOString();
      return item;
    },
  },
];
