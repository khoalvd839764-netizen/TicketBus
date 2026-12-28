import type {
  AdminCardDetail,
  AdminDevice,
  AdminAssignment,
  BlockedItem,
  BlacklistEntry,
  ClientKind,
  PassengerTrip,
  ReviewFlagDetail,
  RoleGrant,
  SettledShift,
  SupportTicketItem,
  SyncResponse,
  TopupOrder,
  UnitAuditLog,
  UserStatus,
  WalletTransaction,
} from "../types";
import { iso, now, vnAt, vnDay, type MockScenario } from "./core";
import { COMPANY_NAMES, getRouteRef } from "./routes";

export type CompanyId = keyof typeof COMPANY_NAMES;

export interface MockUser {
  id: string;
  username: string | null;
  full_name: string | null;
  phone: string;
  company_id: CompanyId | null;
  roles: RoleGrant[];
  status: UserStatus;
  created_by: string | null;
  created_at: string;
  last_login_at: string | null;
  last_login_device: string | null;
  week_hours: number | null;
  pending_phone: { phone: string; by: string; by_id?: string; at: string } | null;
}

export interface MockSession {
  id: string;
  user_id: string;
  client: ClientKind;
  device_label: string;
  refresh_token: string;
  created_at: string;
  expires_at: string;
  revoked: boolean;
}

export interface MockTrustedBrowser {
  id: string;
  user_id: string;
  token_hash: string;
  device_label: string;
  created_at: number;
  last_used_at: number;
  expires_at: number;
  revoked_at: number | null;
  revoked_reason: string | null;
}

export interface MockDevice extends AdminDevice {
  company_id: CompanyId;
}

export interface MockUnitAuditLog extends UnitAuditLog {
  company_id: CompanyId;
}

export interface MockEnrollment {
  id: string;
  device_id: string;
  public_key: string;
  user_id: string;
  expires_at: number;
}

export interface MockShift {
  id: string;
  slip_code: string;
  user_id: string;
  company_id: CompanyId;
  role: "CREW" | "CASHIER";
  duty: "DRIVER" | "ATTENDANT" | null;
  route_id: string;
  vehicle_plate: string;
  device_name: string;
  assignment_id: string | null;
  opened_at: string;
  closed_at: string | null;
  device_last_seen: number;
  status: "OPEN" | "CLOSED" | "RECONCILED" | "DISCREPANCY";
  force_closed: boolean;
  force_closed_by?: string;
  /** Nội bộ server: chỉ lộ sau khi người nhận gửi số đếm được. */
  expected_cash: number;
  ticket_count: number;
  received: Pick<SettledShift, "received_cash" | "received_by_name" | "received_at" | "received_note"> & { by: string } | null;
  resolved: Pick<SettledShift, "resolution" | "discrepancy_reason" | "resolved_by_name"> | null;
}

export interface MockWallet {
  balance: number;
  debt: number;
  txs: WalletTransaction[];
  trips: PassengerTrip[];
}

export interface MockCard extends AdminCardDetail {
  uid: string;
  owner_user_id: string;
  owner_phone: string;
  manager_phone: string | null;
}

export interface MockOtp {
  phone: string;
  purpose: "LOGIN" | "RESET_PASSWORD" | "CHANGE_DEVICE";
  code: string;
  used: boolean;
}

/** Ví mẫu của khách đang dùng app theo từng kịch bản. */
export function presetWallet(scenario: MockScenario): MockWallet {
  const route = getRouteRef("route-008");
  const at = vnAt(-1, "07:15");
  const base: MockWallet = { balance: 150000, debt: 0, txs: [], trips: [] };
  const topup = (amount: number): WalletTransaction => ({ id: "tx-seed-topup", type: "TOPUP", amount, created_at: vnAt(-1, "06:00"), scan: null, gateway: "MOMO" });
  const trip = (status: PassengerTrip["status"], fare: number): PassengerTrip => ({
    id: "scan-seed-001",
    route,
    method: "QR",
    boarded_at: at,
    board_stop: { seq: 1, name: "Bến xe Quận 8" },
    status,
    fare_charged: fare,
    fare_rule_applied: "BASE",
  });
  const scan = { id: "scan-seed-001", route, scanned_at: at };
  if (scenario === "in_debt") {
    return {
      balance: 0,
      debt: 6000,
      trips: [trip("DEBT", 7000)],
      txs: [
        { id: "tx-seed-debt", type: "DEBT", amount: -6000, created_at: at, scan, gateway: null },
        { id: "tx-seed-fare", type: "FARE", amount: -1000, created_at: at, scan, gateway: null },
        topup(1000),
      ],
    };
  }
  const balance = scenario === "insufficient_balance" ? 5000 : base.balance;
  return {
    ...base,
    balance,
    trips: [trip("CHARGED", 7000)],
    txs: [{ id: "tx-seed-fare", type: "FARE", amount: -7000, created_at: at, scan, gateway: null }, topup(balance + 7000)],
  };
}

export function createState() {
  const created_at = vnAt(-20, "08:00");
  const user = (
    id: string,
    username: string | null,
    full_name: string,
    phone: string,
    company_id: CompanyId | null,
    roles: RoleGrant[],
    extra: Partial<MockUser> = {},
  ): MockUser => ({
    id,
    username,
    full_name,
    phone,
    company_id,
    roles,
    status: "ACTIVE",
    created_by: "user-admin1",
    created_at,
    last_login_at: vnAt(0, "05:00"),
    last_login_device: null,
    week_hours: company_id ? 38 : null,
    pending_phone: null,
    ...extra,
  });
  const role = (r: RoleGrant["role"], scope: RoleGrant["scope"] = null): RoleGrant[] => [{ role: r, scope }];
  const CREW = role("CREW");
  const PAX = role("PASSENGER");
  const CENTER_BOTH = [...role("MANAGER", "CENTER_OPS"), ...role("MANAGER", "CENTER_CARE")];

  // Theo db/seed/seed_m1.py; khoa.samco và soatve.09 chỉ có ở bản giả lập.
  const users: MockUser[] = [
    user("user-admin1", "admin1", "Quản trị Hệ thống 1", "0900000001", null, role("ADMIN"), { created_by: null }),
    user("user-admin2", "admin2", "Quản trị Hệ thống 2", "0900000002", null, role("ADMIN")),
    user("user-center", "ql.trungtam", "Quản lý Trung tâm", "0900000003", null, CENTER_BOTH),
    user("user-center-ops", "ql.khaithac", "Quản lý Khai thác", "0900000005", null, role("MANAGER", "CENTER_OPS")),
    user("user-center-care", "ql.khachhang", "Quản lý Vé và khách hàng", "0900000006", null, role("MANAGER", "CENTER_CARE")),
    user("user-samco-mgr1", "ql.samco1", "Quản lý SaigonBus 1", "0900000101", "comp-samco", role("MANAGER", "COMPANY")),
    user("user-samco-mgr2", "ql.samco2", "Quản lý SaigonBus 2", "0900000102", "comp-samco", role("MANAGER", "COMPANY")),
    user("user-samco-it", "it.samco", "IT SaigonBus", "0900000103", "comp-samco", role("IT")),
    user("user-samco-crew1", "soatve.08", "Nguyễn Minh Quân", "0900000104", "comp-samco", CREW, { created_by: "user-samco-it" }),
    user("user-samco-cashier1", "thungan.samco", "Lê Thu Hà", "0900000105", "comp-samco", role("CASHIER"), {
      created_by: "user-samco-it",
      last_login_device: "QUAY-A1",
      pending_phone: { phone: "0900000377", by: "IT SaigonBus", at: vnAt(0, "10:12") },
    }),
    user("user-samco-crew2", "soatve.09", "Trần Văn Bình", "0900000106", "comp-samco", CREW),
    user("user-samco-crew3", "soatve.10", "Hồ Thị Ngọc", "0900000108", "comp-samco", CREW, { week_hours: 0 }),
    user("user-samco-locked", "khoa.samco", "Mai Văn Khóa", "0900000107", "comp-samco", CREW, { status: "LOCKED", week_hours: 0 }),
    user("user-htx-mgr1", "ql.htx1", "Quản lý Phương Trang 1", "0900000201", "comp-htx", role("MANAGER", "COMPANY")),
    user("user-htx-mgr2", "ql.htx2", "Quản lý Phương Trang 2", "0900000202", "comp-htx", role("MANAGER", "COMPANY")),
    user("user-htx-it", "it.htx", "IT Phương Trang", "0900000203", "comp-htx", role("IT")),
    user("user-htx-crew1", "soatve.19", "Phạm Đức Anh", "0900000204", "comp-htx", CREW),
    user("user-htx-cashier1", "thungan.htx", "Võ Thị Mai", "0900000205", "comp-htx", role("CASHIER")),
    user("user-pax-ok", null, "Trần Gia Bảo", "0910000001", null, PAX),
    user("user-pax-zero", null, "Nguyễn Thanh Tùng", "0910000002", null, PAX),
    user("user-pax-debt", null, "Huỳnh Thị Lan", "0910000003", null, PAX),
    user("user-pax-noekyc", null, "Đỗ Hoàng Nam", "0910000004", null, PAX),
  ];

  const emptyWallet = (balance: number, debt = 0): MockWallet => ({ balance, debt, txs: [], trips: [] });
  const wallets = new Map<string, MockWallet>([
    ["user-pax-zero", emptyWallet(0)],
    ["user-pax-debt", emptyWallet(0, 15000)],
    ["user-pax-noekyc", emptyWallet(50000)],
  ]);

  const device = (id: string, company_id: CompanyId, kind: MockDevice["kind"], name: string | null, extra: Partial<MockDevice> = {}): MockDevice => ({
    id,
    company_id,
    kind,
    name,
    status: "ACTIVE",
    pairing_code: null,
    attached_to: null,
    suspicious: false,
    enrolled_at: vnAt(-12, "08:00"),
    last_used_at: vnAt(0, "05:00"),
    last_user_name: "Nguyễn Minh Quân",
    requested_shift: null,
    approved_in_emergency: false,
    decision_note: null,
    ...extra,
  });
  const devices: MockDevice[] = [
    device("dev-pos-pending-001", "comp-samco", "POS", null, {
      status: "PENDING",
      pairing_code: "A7K92M",
      enrolled_at: iso(now() - 600_000),
      last_used_at: null,
      requested_shift: { start_at: vnAt(0, "05:30"), route_ref: "08", counter_location: null },
    }),
    device("dev-pos-01", "comp-samco", "POS", "POS-08-01"),
    device("dev-reader-01", "comp-samco", "EXIT_READER", "CUA-01", { attached_to: "51B-150.01", last_user_name: null }),
    device("dev-counter-01", "comp-samco", "COUNTER", "QUAY-A1", { attached_to: "Quầy bến A", last_user_name: "Lê Thu Hà" }),
    device("dev-pos-htx", "comp-htx", "POS", "POS-19-01", { last_user_name: "Phạm Đức Anh" }),
  ];

  const assignment = (id: string, user_id: string, user_name: string, routeRef: string, plate: string, start: string, end: string): AdminAssignment => ({
    id,
    user_id,
    user_name,
    role: "CREW",
    duty: "ATTENDANT",
    pos_holder: true,
    route: getRouteRef(`route-${routeRef}`),
    vehicle_plate: plate,
    counter_location: null,
    start_at: vnAt(0, start),
    end_at: vnAt(0, end),
    status: "PUBLISHED",
  });
  const assignments: AdminAssignment[] = [
    assignment("assign-001", "user-samco-crew1", "Nguyễn Minh Quân", "008", "51B-123.45", "05:30", "13:30"),
    assignment("assign-002", "user-samco-crew1", "Nguyễn Minh Quân", "150", "51B-150.01", "13:30", "21:30"),
    assignment("assign-003", "user-htx-crew1", "Phạm Đức Anh", "019", "51B-678.90", "05:30", "13:30"),
  ];

  const shift = (id: string, user_id: string, company_id: CompanyId, routeRef: string, extra: Partial<MockShift> = {}): MockShift => ({
    id,
    slip_code: `CA-${vnDay(-1).replace(/-/g, "")}-${id.slice(-3)}`,
    user_id,
    company_id,
    role: "CREW",
    duty: "ATTENDANT",
    route_id: `route-${routeRef}`,
    vehicle_plate: company_id === "comp-htx" ? "51B-678.90" : "51B-123.45",
    device_name: company_id === "comp-htx" ? "POS-19-01" : "POS-08-01",
    assignment_id: null,
    opened_at: vnAt(-1, "05:30"),
    closed_at: vnAt(-1, "08:30"),
    device_last_seen: now() - 3600_000,
    status: "CLOSED",
    force_closed: false,
    expected_cash: 70000,
    ticket_count: 10,
    received: null,
    resolved: null,
    ...extra,
  });
  const received = (cash: number) => ({ received_cash: cash, received_by_name: "Lê Thu Hà", received_at: vnAt(-1, "14:05"), received_note: null, by: "user-samco-cashier1" });
  const shifts: MockShift[] = [
    shift("shift-closed-001", "user-samco-crew1", "comp-samco", "008"),
    shift("shift-open-002", "user-samco-crew2", "comp-samco", "008", {
      opened_at: vnAt(0, "05:30"),
      closed_at: null,
      status: "OPEN",
      device_last_seen: now() - 120_000,
      expected_cash: 35000,
      ticket_count: 5,
    }),
    shift("shift-ok-003", "user-samco-crew2", "comp-samco", "008", { status: "RECONCILED", received: received(70000) }),
    shift("shift-diff-004", "user-samco-crew1", "comp-samco", "150", { status: "DISCREPANCY", expected_cash: 90000, ticket_count: 6, received: received(85000) }),
    shift("shift-htx-005", "user-htx-crew1", "comp-htx", "019"),
    shift("shift-htx-006", "user-htx-crew1", "comp-htx", "053", { status: "RECONCILED", expected_cash: 42000, ticket_count: 6, received: { ...received(42000), received_by_name: "Võ Thị Mai", by: "user-htx-cashier1" } }),
  ];

  const card = (id: string, uid: string, suffix: string, extra: Partial<MockCard> = {}): MockCard => ({
    id,
    uid,
    uid_suffix: suffix,
    owner_user_id: "user-pax-ok",
    owner_phone: "0910000001",
    manager_phone: null,
    owner_phone_masked: "*******001",
    manager_phone_masked: null,
    card_type: "STANDARD",
    status: "ACTIVE",
    under_review: false,
    issued_at: vnAt(-20, "08:00"),
    locked_at: null,
    lock_reason: null,
    balance: 0,
    suspicious_scans: [],
    ...extra,
  });
  const evidence = (seq: number, routeRef: string, time: string, stop: string, note: string | null) => ({
    scan_id: `scan-ev-${seq}`,
    device_seq: seq,
    scanned_at: vnAt(-1, time),
    method: "NFC" as const,
    route: getRouteRef(`route-${routeRef}`),
    vehicle_plate: routeRef === "019" ? "51B-201.18" : "51B-130.02",
    direction: "OUT" as const,
    stop_name: stop,
    note,
    missing: false,
  });
  const cards: MockCard[] = [
    card("card-4821", "NFC-SEED-LOCKED-001", "4821", { status: "LOCKED", locked_at: vnAt(0, "09:05"), lock_reason: "LOST" }),
    card("card-7730", "NFC-SEED-REVIEW-7730", "7730", {
      status: "LOCKED",
      under_review: true,
      locked_at: vnAt(-1, "18:12"),
      lock_reason: "SUSPECTED_CLONE",
      suspicious_scans: [evidence(1, "008", "18:08", "Trạm 4", "Lên xe"), evidence(2, "019", "18:10", "Trạm 9", "Cách lượt trước 2 phút, khác xe")],
    }),
    card("card-5102", "NFC-SEED-OK-5102", "5102", { manager_phone: "0910000004", manager_phone_masked: "*******004" }),
  ];

  const flag = (id: string, extra: Partial<ReviewFlagDetail>): ReviewFlagDetail => ({
    id,
    kind: "CARD_TWO_BUSES",
    target_type: "CARD",
    target_label: "Thẻ 7730, tuyến 08 và 19",
    scan_count: 2,
    occurred_at: vnAt(-1, "18:10"),
    status: "OPEN",
    conclusion: null,
    company: { id: "comp-samco", name: COMPANY_NAMES["comp-samco"] },
    user_name: null,
    missing_count: null,
    shift_scan_count: null,
    scans: cards[1].suspicious_scans,
    ...extra,
  });
  const reviewFlags: ReviewFlagDetail[] = [
    flag("flag-001", {}),
    flag("flag-002", {
      kind: "CHAIN_GAP",
      target_type: "DEVICE",
      target_label: "Máy POS-08-01",
      scan_count: 3,
      user_name: "Nguyễn Minh Quân",
      missing_count: 3,
      shift_scan_count: 58,
      scans: [
        evidence(21, "008", "06:36", "Trạm 6", null),
        ...[22, 23, 24].map((seq) => ({ scan_id: null, device_seq: seq, scanned_at: null, method: null, route: null, vehicle_plate: null, direction: null, stop_name: null, note: "Máy chủ chưa nhận được", missing: true })),
      ],
    }),
    flag("flag-003", { kind: "MANUAL_HIGH", target_type: "SHIFT", target_label: "Ca hôm qua, tuyến 19", scan_count: 46, status: "CONFIRMED", conclusion: "Đã nhắc đơn vị" }),
    flag("flag-004", {
      kind: "QR_TWO_BUSES",
      target_type: "USER",
      target_label: "Khách Trần Gia Bảo, dùng vé tháng trên hai xe",
      scan_count: 2,
      occurred_at: vnAt(0, "08:25"),
      status: "OPEN",
      user_name: "Trần Gia Bảo",
    }),
    flag("flag-005", {
      kind: "MANUAL_HIGH",
      target_type: "SHIFT",
      target_label: "Ca sáng hôm nay, tuyến 19",
      scan_count: 34,
      occurred_at: vnAt(0, "09:15"),
      status: "OPEN",
      company: { id: "comp-htx", name: COMPANY_NAMES["comp-htx"] },
      user_name: "Phạm Đức Anh",
      shift_scan_count: 62,
    }),
  ];

  const sessions = new Map<string, MockSession>();
  for (const [id, user_id, client, label] of [
    ["sess-seed-mgr", "user-samco-mgr1", "admin", "Chrome trên Windows"],
    ["sess-seed-it", "user-samco-it", "admin", "Firefox trên Linux"],
    ["sess-seed-crew", "user-samco-crew2", "pos", "POS-08-01"],
    ["sess-seed-cashier", "user-samco-cashier1", "counter", "QUAY-A1"],
  ] as const) {
    sessions.set(id, { id, user_id, client, device_label: label, refresh_token: `seed-${id}`, created_at: vnAt(0, "05:00"), expires_at: iso(now() + 8 * 3600_000), revoked: false });
  }

  return {
    scenario: "normal" as MockScenario,
    online: true,
    latencyMs: 0,
    /** Tăng lên để mọi access token đã cấp hết hạn. */
    accessGeneration: 0,
    counter: 0,
    users,
    sessions,
    wallets,
    /** Khách đang dùng app: đích của QR mẫu và các lệnh đặt ví. */
    passengerId: "user-pax-ok",
    otps: new Map<string, MockOtp>(),
    passengerDevices: new Map<string, { device_id: string; public_key: string }>(),
    challenges: new Map<string, string>(),
    devices,
    deviceKeys: new Map<string, string>(),
    enrollments: new Map<string, MockEnrollment>(),
    assignments,
    shifts,
    processedEvents: new Map<string, SyncResponse["acks"][number]>(),
    /** Lượt đã nhận trong chuyến: `trip_id|chủ thể` -> giờ quét. */
    tripSubjects: new Map<string, number>(),
    /** Chủ ví của từng lượt, cho lượt trẻ đi cùng. */
    scanAccounts: new Map<string, string>(),
    shiftCounts: new Map<string, Record<string, number>>(),
    trips: new Map<string, { shiftId: string; direction: "OUT" | "BACK"; started_at: string; ended: boolean }>(),
    topups: new Map<string, { order: TopupOrder; userId: string; createdBy?: string }>(),
    topupKeys: new Map<string, { orderId: string; body: string }>(),
    topupOutcome: "SUCCEEDED" as "SUCCEEDED" | "FAILED" | "HOLD",
    cards,
    reviewFlags,
    supportTickets: [
      {
        id: "st-1",
        user_id: "user-samco-crew1",
        user_name: "Nguyễn Minh Quân",
        company_id: "comp-samco",
        device_id: "dev-pos-pending-001",
        device_name: null,
        kind: "DEVICE",
        description: "Đổi sang máy dự phòng giữa ca, cần duyệt mã A7K 92M",
        during_shift: true,
        status: "OPEN",
        handled_by: null,
        handled_by_name: null,
        resolution: null,
        pending_phone: null,
        created_at: vnAt(0, "08:15"),
        resolved_at: null,
        messages: [],
      },
      {
        id: "st-2",
        user_id: "user-samco-locked",
        user_name: "Mai Văn Khóa",
        company_id: "comp-samco",
        device_id: "dev-pos-01",
        device_name: "POS-08-01",
        kind: "ACCOUNT",
        description: "Tài khoản bị khóa sau khi tìm lại điện thoại, đề nghị mở khóa và kiểm tra POS",
        during_shift: true,
        status: "IN_PROGRESS",
        handled_by: "user-samco-it",
        handled_by_name: "IT SaigonBus",
        resolution: null,
        pending_phone: null,
        created_at: vnAt(0, "07:40"),
        resolved_at: null,
        messages: [
          {
            id: "msg-seed-1",
            author_name: "IT SaigonBus",
            from_it: true,
            body: "Đã xác nhận bạn giữ lại được điện thoại chưa?",
            created_at: vnAt(0, "07:45"),
          },
        ],
      },
      {
        id: "st-3",
        user_id: "user-samco-cashier1",
        user_name: "Lê Thu Hà",
        company_id: "comp-samco",
        device_id: "dev-counter-01",
        device_name: "QUAY-A1",
        kind: "ACCOUNT",
        description: "Đổi số điện thoại nhận OTP do đổi SIM mới",
        during_shift: false,
        status: "WAITING_MANAGER",
        handled_by: "user-samco-it",
        handled_by_name: "IT SaigonBus",
        resolution: null,
        pending_phone: "*******377",
        created_at: vnAt(0, "09:50"),
        resolved_at: null,
        messages: [],
      },
      {
        id: "st-4",
        user_id: "user-samco-crew2",
        user_name: "Trần Văn Bình",
        company_id: "comp-samco",
        device_id: "dev-reader-01",
        device_name: "CUA-01",
        kind: "NETWORK",
        description: "Đầu đọc cửa ra xe 51B-150.01 chậm đồng bộ khi qua hầm Thủ Thiêm",
        during_shift: false,
        status: "OPEN",
        handled_by: null,
        handled_by_name: null,
        resolution: null,
        pending_phone: null,
        created_at: vnAt(0, "06:30"),
        resolved_at: null,
        messages: [],
      },
      {
        id: "st-5",
        user_id: "user-samco-crew1",
        user_name: "Nguyễn Minh Quân",
        company_id: "comp-samco",
        device_id: "dev-pos-01",
        device_name: "POS-08-01",
        kind: "OTHER",
        description: "Cuộn giấy in biên lai bị mờ, cần hướng dẫn thay giấy",
        during_shift: false,
        status: "RESOLVED",
        handled_by: "user-samco-it",
        handled_by_name: "IT SaigonBus",
        resolution: "Đã hướng dẫn lắp lại cuộn giấy nhiệt và vệ sinh đầu in.",
        pending_phone: null,
        created_at: vnAt(-1, "14:20"),
        resolved_at: vnAt(-1, "14:45"),
        messages: [],
      },
    ] as SupportTicketItem[],
    unitAuditLogs: [
      {
        id: "ua-seed-1",
        company_id: "comp-samco" as CompanyId,
        at: vnAt(0, "10:12"),
        action: "USER_PHONE_CHANGE_REQUEST",
        entity: "users",
        actor_name: "IT SaigonBus",
        target_name: "Lê Thu Hà",
        reason: "Nhân viên đổi SIM mới",
        reference: null,
        roles_before: null,
        roles_after: null,
      },
      {
        id: "ua-seed-2",
        company_id: "comp-samco" as CompanyId,
        at: vnAt(0, "09:30"),
        action: "USER_UPDATE",
        entity: "users",
        actor_name: "IT SaigonBus",
        target_name: "Nguyễn Minh Quân",
        reason: null,
        reference: null,
        roles_before: ["CREW"],
        roles_after: ["CREW", "CASHIER"],
      },
      {
        id: "ua-seed-3",
        company_id: "comp-samco" as CompanyId,
        at: vnAt(0, "08:45"),
        action: "DEVICE_APPROVE",
        entity: "devices",
        actor_name: "IT SaigonBus",
        target_name: "POS-08-01",
        reason: null,
        reference: "st-1",
        roles_before: null,
        roles_after: null,
      },
      {
        id: "ua-seed-4",
        company_id: "comp-samco" as CompanyId,
        at: vnAt(-1, "16:20"),
        action: "SESSION_REVOKE_REMOTE",
        entity: "sessions",
        actor_name: "IT SaigonBus",
        target_name: "Trần Văn Bình",
        reason: "Quên đăng xuất sau ca",
        reference: null,
        roles_before: null,
        roles_after: null,
      },
      {
        id: "ua-seed-5",
        company_id: "comp-samco" as CompanyId,
        at: vnAt(-2, "14:10"),
        action: "USER_LOCK",
        entity: "users",
        actor_name: "IT SaigonBus",
        target_name: "Mai Văn Khóa",
        reason: "Mất điện thoại cá nhân",
        reference: null,
        roles_before: null,
        roles_after: null,
      },
      {
        id: "ua-seed-6",
        company_id: "comp-htx" as CompanyId,
        at: vnAt(0, "08:00"),
        action: "DEVICE_APPROVE",
        entity: "devices",
        actor_name: "IT Phương Trang",
        target_name: "POS-19-01",
        reason: null,
        reference: null,
        roles_before: null,
        roles_after: null,
      },
    ] as MockUnitAuditLog[],
    blacklist: {
      version: 1,
      current: new Map<string, BlacklistEntry>(),
      log: [] as Array<{ version: number; key: string; entry: BlacklistEntry; removed: boolean }>,
    },
    trustedBrowsers: new Map<string, MockTrustedBrowser>(),
    trustedBrowserCookieJar: [] as string[],
  };
}

export type MockState = ReturnType<typeof createState>;

export const nextId = (s: MockState, prefix: string) => `${prefix}-${++s.counter}`;

export function appendUnitAudit(
  s: MockState,
  entry: Omit<MockUnitAuditLog, "id" | "at"> & { at?: string },
): void {
  s.unitAuditLogs.unshift({
    id: nextId(s, "ua"),
    at: entry.at ?? iso(),
    ...entry,
  });
}

export function walletOf(s: MockState, userId: string): MockWallet {
  let wallet = s.wallets.get(userId);
  if (!wallet) {
    wallet = userId === "user-pax-ok" ? presetWallet(s.scenario) : { balance: 0, debt: 0, txs: [], trips: [] };
    s.wallets.set(userId, wallet);
  }
  return wallet;
}

export function companyRef(id: CompanyId | null) {
  return id ? { id, name: COMPANY_NAMES[id] } : null;
}

export function blockedItems(s: MockState): Array<BlockedItem & { search: string }> {
  const cards = s.cards
    .filter((c) => c.status === "LOCKED")
    .map((c) => ({
      id: `blk-${c.id}`,
      target_type: "CARD" as const,
      target_id: c.id,
      label: `Thẻ ${c.uid_suffix}`,
      reason: c.lock_reason ?? ("LOST" as const),
      debt: 0,
      blocked_at: c.locked_at ?? iso(),
      state: c.under_review ? ("UNDER_REVIEW" as const) : ("LOCKED" as const),
      search: `${c.uid_suffix} ${c.owner_phone}`,
    }));
  const debtors = s.users
    .filter((u) => u.roles.some((r) => r.role === "PASSENGER") && walletOf(s, u.id).debt > 0)
    .map((u) => ({
      id: `blk-${u.id}`,
      target_type: "USER" as const,
      target_id: u.id,
      label: maskPhone(u.phone),
      reason: "DEBT" as const,
      debt: walletOf(s, u.id).debt,
      blocked_at: vnAt(-1, "18:00"),
      state: "BLOCKED" as const,
      search: u.phone,
    }));
  return [...debtors, ...cards];
}

export const maskPhone = (phone: string) => "*".repeat(Math.max(phone.length - 3, 3)) + phone.slice(-3);
