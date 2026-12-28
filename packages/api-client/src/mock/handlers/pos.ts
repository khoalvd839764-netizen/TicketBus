import type {
  BlacklistEntry,
  PassengerTrip,
  PosEvent,
  PosLoginResult,
  ReferenceItem,
  ReferenceKind,
  ScanCode,
  ScanEvent,
  ScanResult,
  ShiftAssignment,
  SignedEvent,
  SyncResponse,
} from "../../types";
import { fail, iso, notFound, now, str, vnDay, type Ctx, type Endpoint } from "../core";
import { COMPANY_NAMES, getReferenceRoute, getRouteDetail, getRouteRef } from "../routes";
import { blockedItems, nextId, walletOf, type MockDevice, type MockShift, type MockState, type MockUser } from "../state";
import { checkClientRole, checkCredentials, issueSession } from "./auth";
import { checkProof, deviceChallenge } from "./passenger";

const CREW = ["CREW"];
const CHILD_FARE = 3000;
const ELDERLY_MIN_AGE = "60";

const POLICY: Record<string, string> = {
  ELDERLY_MIN_AGE,
  ELDERLY_FARE: "0",
  INFANT_MAX_AGE: "6",
  CHILD_MAX_AGE: "16",
  CHILD_FARE: String(CHILD_FARE),
  CROWDING_LOW_PCT: "40",
  CROWDING_HIGH_PCT: "75",
  CROWDING_DEFAULT_SEATS: "50",
};

/** QR mẫu của một khách, ký tại `issuedAt`. Chuỗi khác là QR còn hạn của khách đang dùng app. */
export const mockQr = (userId: string, issuedAt: number = Date.now()) => `TBQR:${userId}:${issuedAt}`;

const deviceInfo = (d: MockDevice) => ({ id: d.id, name: d.name ?? "", kind: d.kind, company_name: COMPANY_NAMES[d.company_id] });

function activeResult(state: MockState, user: MockUser, device: MockDevice): PosLoginResult {
  device.last_used_at = iso();
  device.last_user_name = user.full_name;
  // Yêu cầu duyệt chỉ đổi lấy token một lần; các lần sau phải có mật khẩu.
  for (const e of state.enrollments.values()) if (e.device_id === device.id) state.enrollments.delete(e.id);
  return {
    ...issueSession(state, user, "pos", device.name ?? "POS"),
    device_status: "ACTIVE",
    device: { ...deviceInfo(device), certificate: "bW9jay1wb3MtY2VydA==" },
    hmac_key: "bW9jay1obWFjLWtleS0zMmJ5dGVz",
    cccd_hash_key: "bW9jay1jY2NkLWhhc2gta2V5",
    event_chain: null,
  };
}

/** Trạng thái một máy đã gửi yêu cầu: ACTIVE kèm token, PENDING, hoặc lỗi. */
function enrollmentResult(state: MockState, enrollmentId: string): PosLoginResult {
  const enrollment = state.enrollments.get(enrollmentId) ?? notFound("Yêu cầu duyệt máy");
  const device = state.devices.find((d) => d.id === enrollment.device_id)!;
  const user = state.users.find((u) => u.id === enrollment.user_id)!;
  if (device.status === "REJECTED") {
    fail(403, "DEVICE_REJECTED", "Máy này không được duyệt, liên hệ IT đơn vị.", { reason: device.decision_note ?? undefined });
  }
  if (device.status === "REVOKED") fail(403, "DEVICE_REVOKED", "Máy đã bị thu hồi.");
  if (device.status === "SUSPENDED") fail(403, "DEVICE_SUSPENDED", "Máy đang bị tạm khóa, liên hệ IT đơn vị.");
  if (now() >= enrollment.expires_at) fail(410, "ENROLLMENT_EXPIRED", "Yêu cầu chờ quá 24 giờ, đăng nhập lại.");
  if (device.status === "ACTIVE") {
    if (user.status !== "ACTIVE") fail(403, "ACCOUNT_NOT_ACTIVE", "Tài khoản đang bị khóa.");
    return activeResult(state, user, device);
  }
  return {
    device_status: "PENDING",
    enrollment_id: enrollment.id,
    pairing_code: device.pairing_code!,
    user_name: user.full_name ?? "",
    expires_at: iso(enrollment.expires_at),
    poll_after_seconds: 5,
  };
}

const todayAssignments = (state: MockState, userId: string) =>
  state.scenario === "not_assigned"
    ? []
    : state.assignments.filter((a) => a.user_id === userId && a.status !== "CANCELLED" && a.start_at.startsWith(vnDay()));

function pairingCode(key: string): string {
  let hash = 0;
  for (const c of key) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return hash.toString(36).toUpperCase().padStart(6, "0").slice(-6);
}

function login({ state, body }: Ctx): unknown {
  const user = checkCredentials(state, body.username, body.password);
  const proof = body.device as Record<string, unknown> | undefined;
  if (!proof) {
    // Như BE00 hiện tại (chưa có chứng minh máy): chỉ cấp token, không có khóa hay chứng chỉ.
    checkClientRole(user, "pos");
    if (state.scenario === "device_pending" || state.scenario === "device_rejected") fail(422, "VALIDATION_ERROR", "Thiếu device.");
    return issueSession(state, user, "pos", str(body.device_label) || "POS-08-01");
  }
  checkClientRole(user, "pos", ["IT"]);
  const key = checkProof(state, proof);
  if (state.scenario === "wrong_company") {
    fail(403, "COMPANY_MISMATCH", "Tài khoản không thuộc đơn vị của máy POS này.", {
      device_company_name: COMPANY_NAMES["comp-htx"],
      user_company_name: COMPANY_NAMES[user.company_id!],
    });
  }
  if (state.scenario === "device_rejected") {
    fail(403, "DEVICE_REJECTED", "Máy này không được duyệt, liên hệ IT đơn vị.", { reason: "Không phải máy của đơn vị." });
  }
  const known = state.devices.find((d) => d.id === state.deviceKeys.get(key));
  if (known && known.company_id !== user.company_id) {
    fail(403, "COMPANY_MISMATCH", "Tài khoản không thuộc đơn vị của máy POS này.", {
      device_company_name: COMPANY_NAMES[known.company_id],
      user_company_name: COMPANY_NAMES[user.company_id!],
    });
  }
  const isIt = user.roles.some((r) => r.role === "IT");
  if (known?.status === "REVOKED") fail(403, "DEVICE_REVOKED", "Máy đã bị thu hồi.");
  if (known?.status === "SUSPENDED") fail(403, "DEVICE_SUSPENDED", "Máy đang bị tạm khóa, liên hệ IT đơn vị.");
  if (known?.status === "REJECTED") {
    fail(403, "DEVICE_REJECTED", "Máy này không được duyệt, liên hệ IT đơn vị.", { reason: known.decision_note ?? undefined });
  }

  const register = (extra: Partial<MockDevice>): MockDevice => {
    const device: MockDevice = {
      id: nextId(state, "dev-pos"), company_id: user.company_id!, kind: "POS", name: null, status: "ACTIVE",
      pairing_code: null, attached_to: null, suspicious: false, enrolled_at: iso(), last_used_at: null,
      last_user_name: user.full_name, requested_shift: null, approved_in_emergency: false, decision_note: null,
      ...extra,
    };
    state.devices.push(device);
    state.deviceKeys.set(key, device.id);
    return device;
  };

  if (isIt) {
    const device = known ?? register({ name: str(body.device_name) || "POS-MOI" });
    return { device_status: "PREPARED", device: deviceInfo(device) };
  }
  if (known?.status === "ACTIVE") return activeResult(state, user, known);
  const pending = [...state.enrollments.values()].find((e) => e.public_key === key);
  if (known && pending && now() < pending.expires_at) return enrollmentResult(state, pending.id);

  const [shift] = todayAssignments(state, user.id);
  if (!shift) fail(403, "NO_SHIFT_TODAY", "Bạn chưa được phân ca hôm nay.");
  if (state.scenario !== "device_pending") {
    // Ngoài kịch bản chờ duyệt, khóa lạ được coi là máy POS-08-01 đã duyệt từ trước.
    const seeded = state.devices.find((d) => d.kind === "POS" && d.company_id === user.company_id && d.status === "ACTIVE") ?? register({ name: "POS-MOI" });
    state.deviceKeys.set(key, seeded.id);
    return activeResult(state, user, seeded);
  }
  const device = register({
    status: "PENDING",
    pairing_code: pairingCode(key),
    requested_shift: { start_at: shift.start_at, route_ref: shift.route?.ref ?? null, counter_location: null },
  });
  const id = nextId(state, "enr");
  state.enrollments.set(id, { id, device_id: device.id, public_key: key, user_id: user.id, expires_at: now() + 24 * 3600_000 });
  return enrollmentResult(state, id);
}

function claim({ state, params, body }: Ctx) {
  const enrollment = state.enrollments.get(params.enrollment_id) ?? notFound("Yêu cầu duyệt máy");
  if (checkProof(state, body) !== enrollment.public_key) fail(400, "DEVICE_PROOF_INVALID", "Khóa không khớp yêu cầu duyệt.");
  return enrollmentResult(state, enrollment.id);
}

function shiftAssignment(state: MockState, id: string, userId: string): ShiftAssignment {
  const a = todayAssignments(state, userId).find((x) => x.id === id) ?? fail(404, "ASSIGNMENT_NOT_FOUND", "Không tìm thấy phân công.");
  const route = a.route!;
  const stopCount = getRouteDetail(route.id)!.fare_mode === "STOP_COUNT";
  return {
    id: a.id,
    route,
    fare_mode: stopCount ? "STOP_COUNT" : "FLAT",
    vehicle_plate: a.vehicle_plate ?? "",
    has_exit_reader: stopCount,
    duty: a.duty,
    start_at: a.start_at,
    end_at: a.end_at,
    planned_trip_count: null,
  };
}

const openShiftOf = (state: MockState, userId: string) => state.shifts.find((s) => s.user_id === userId && s.status === "OPEN");

const posShift = (state: MockState, shift: MockShift) => ({
  id: shift.id,
  assignment: shiftAssignment(state, shift.assignment_id!, shift.user_id),
  opened_at: shift.opened_at,
  clock_offset_ms: 0,
  status: shift.status === "OPEN" ? "OPEN" : "CLOSED",
});

/** So danh sách chặn hiện tại với bản trước; có đổi thì tăng phiên bản. */
function syncBlacklist(state: MockState) {
  const next = new Map<string, BlacklistEntry>();
  for (const item of blockedItems(state)) {
    const card = state.cards.find((c) => c.id === item.target_id);
    const match_key = card?.uid ?? item.target_id;
    const target_type = card ? "CARD" : item.target_type;
    next.set(`${target_type}:${match_key}`, { target_type, match_key, reason: item.reason, child_qr_version: null });
  }
  const list = state.blacklist;
  const changes = [
    ...[...next].filter(([k, v]) => list.current.get(k)?.reason !== v.reason).map(([key, entry]) => ({ key, entry, removed: false })),
    ...[...list.current].filter(([k]) => !next.has(k)).map(([key, entry]) => ({ key, entry, removed: true })),
  ];
  if (changes.length === 0) return;
  list.version += 1;
  list.log.push(...changes.map((c) => ({ ...c, version: list.version })));
  list.current = next;
}

function reference({ state, query, auth }: Ctx) {
  const assignmentId = query.get("assignment_id") ?? openShiftOf(state, auth.user.id)?.assignment_id ?? "";
  const route = getReferenceRoute(shiftAssignment(state, assignmentId, auth.user.id).route.id);
  const known = new Map(
    (query.get("known") ?? "").split(",").filter(Boolean).map((pair) => {
      const [kind, version] = pair.split(":");
      return [kind as ReferenceKind, Number(version)];
    }),
  );
  syncBlacklist(state);
  const list = state.blacklist;
  const since = known.get("BLACKLIST");
  const full = since === undefined || since < 1 || since > list.version;
  const latest = new Map(list.log.filter((c) => !full && c.version > since!).map((c) => [c.key, c]));
  const items: ReferenceItem[] = [
    {
      kind: "BLACKLIST",
      version: list.version,
      data: full
        ? { full: true, upserts: [...list.current.values()], removals: [] }
        : {
            full: false,
            upserts: [...latest.values()].filter((c) => !c.removed).map((c) => c.entry),
            removals: [...latest.values()].filter((c) => c.removed).map((c) => ({ target_type: c.entry.target_type, match_key: c.entry.match_key })),
          },
    },
    { kind: "REVOKED_CERTS", version: 1, data: [] },
    { kind: "SERVER_KEYS", version: 1, data: [{ key_id: "k1", public_key: "bW9jay1wdWI=", valid_to: null }] },
    { kind: "POLICY", version: 1, data: POLICY },
    // Đổi tuyến theo ca thì phiên bản cũng đổi.
    { kind: "ROUTE", version: Number(route.ref), data: route },
    { kind: "PLANNED_TRIPS", version: 1, data: [] },
  ];
  return { server_time: iso(), items: items.filter((i) => known.get(i.kind) !== i.version) };
}

const result = (event: ScanEvent, over: Partial<ScanResult>): ScanResult => ({
  event_id: event.event_id,
  result: "GREEN",
  code: "OK",
  method: event.method,
  fare_charged: 0,
  fare_rule_applied: null,
  is_max_fare: false,
  exit_methods: [],
  previous_scanned_at: null,
  ...over,
});
const red = (event: ScanEvent, code: ScanCode) => result(event, { result: "RED", code, fare_charged: null });

/** Trừ ví; thiếu thì phần còn lại thành nợ. */
function charge(state: MockState, userId: string, event: ScanEvent, routeId: string, fare: number, rule: string) {
  const wallet = walletOf(state, userId);
  const paid = Math.min(wallet.balance, fare);
  wallet.balance -= paid;
  wallet.debt += fare - paid;
  const route = getRouteRef(routeId);
  const at = iso(event.occurred_at);
  const scan = { id: event.event_id, route, scanned_at: at };
  if (paid > 0) wallet.txs.unshift({ id: nextId(state, "tx"), type: "FARE", amount: -paid, created_at: at, scan, gateway: null });
  if (fare > paid) wallet.txs.unshift({ id: nextId(state, "tx"), type: "DEBT", amount: paid - fare, created_at: at, scan, gateway: null });
  const trip: PassengerTrip = {
    id: event.event_id,
    route,
    method: event.method,
    boarded_at: at,
    board_stop: event.stop_seq ? { seq: event.stop_seq, name: `Trạm ${event.stop_seq}` } : null,
    status: fare > paid ? "DEBT" : "CHARGED",
    fare_charged: fare,
    fare_rule_applied: rule,
  };
  wallet.trips.unshift(trip);
}

function judge(state: MockState, event: ScanEvent): ScanResult {
  const routeId = state.shifts.find((s) => s.id === event.shift_id)?.route_id ?? "route-008";
  const route = getRouteDetail(routeId)!;
  let account = state.passengerId;
  let subject: string | null = null;
  let card: MockState["cards"][number] | undefined;

  if (event.method === "QR") {
    if (event.qr.startsWith("invalid")) return red(event, "QR_INVALID");
    const signed = /^TBQR:([^:]+):(\d+)$/.exec(event.qr);
    if (signed) {
      if (!state.users.some((u) => u.id === signed[1])) return red(event, "QR_INVALID");
      if (Math.abs(event.occurred_at - Number(signed[2])) > 90_000) return red(event, "QR_EXPIRED");
      account = signed[1];
    }
    subject = `account:${account}`;
  } else if (event.method === "NFC") {
    card = state.cards.find((c) => c.uid === event.card_uid);
    if (!card) return red(event, "UNKNOWN_CARD");
    account = card.owner_user_id;
    subject = `account:${account}`;
  } else if (event.method === "CCCD") {
    subject = `cccd:${event.cccd_hash}`;
  } else if (event.method === "CHILD_QR") {
    subject = `child:${event.qr}`;
  } else if (event.method === "COMPANION") {
    account = state.scanAccounts.get(event.companion_of_id) ?? account;
  }

  const key = subject ? `${event.trip_id}|${subject}` : null;
  const previous = key ? state.tripSubjects.get(key) : undefined;
  if (previous !== undefined) {
    return result(event, { result: "YELLOW", code: "ALREADY_SCANNED", previous_scanned_at: iso(previous) });
  }
  if (card?.status === "LOCKED") return red(event, "BLOCKED");

  const accept = (over: Partial<ScanResult>) => {
    if (key) state.tripSubjects.set(key, event.occurred_at);
    state.scanAccounts.set(event.event_id, account);
    const counts = state.shiftCounts.get(event.shift_id) ?? {};
    counts[event.method] = (counts[event.method] ?? 0) + 1;
    state.shiftCounts.set(event.shift_id, counts);
    return result(event, over);
  };

  if (event.method === "CASH") {
    const shift = state.shifts.find((s) => s.id === event.shift_id);
    if (shift) {
      shift.expected_cash += event.cash_amount;
      shift.ticket_count += 1;
    }
    return accept({ fare_charged: event.cash_amount, fare_rule_applied: "CASH_SINGLE" });
  }
  if (event.method === "MANUAL_FREE") return accept({ fare_rule_applied: event.manual_reason });
  if (event.method === "CCCD") {
    const age = Number(iso(event.occurred_at).slice(0, 4)) - event.birth_year;
    return age >= Number(POLICY.ELDERLY_MIN_AGE) ? accept({ fare_rule_applied: "AGE_FREE" }) : red(event, "AGE_NOT_ELIGIBLE");
  }

  const child = event.method === "CHILD_QR" || event.method === "COMPANION";
  const fare = child ? CHILD_FARE : route.listed_fare;
  // Lượt mất mạng chỉ là ghi nhận: thiếu tiền thì ghi nợ. Trẻ đi một mình cũng không bị bỏ lại.
  if (event.mode === "ONLINE" && event.method !== "CHILD_QR") {
    const wallet = walletOf(state, account);
    if (wallet.debt > 0) return red(event, "IN_DEBT");
    if (wallet.balance < fare) return red(event, "INSUFFICIENT_BALANCE");
  }
  const rule = child ? "CHILD_FARE" : "BASE";
  charge(state, account, event, routeId, fare, rule);
  const stopCount = route.fare_mode === "STOP_COUNT" && !child;
  return accept({ fare_charged: fare, fare_rule_applied: rule, is_max_fare: stopCount, exit_methods: stopCount ? route.exit_methods : [] });
}

function sync({ state, body, auth }: Ctx): SyncResponse {
  const events = Array.isArray(body.events) ? (body.events as SignedEvent[]) : [];
  // auth rỗng: gửi bằng sync-token của máy đã thu hồi
  const own = auth ? openShiftOf(state, auth.user.id) : undefined;
  if (own) own.device_last_seen = now();
  return {
    acks: events.map((signed): SyncResponse["acks"][number] => {
      let event: PosEvent;
      try {
        event = JSON.parse(signed.payload) as PosEvent;
      } catch {
        return { event_id: "invalid", status: "REJECTED", scan: null, reject_code: "EVENT_PAYLOAD_INVALID" };
      }
      const existing = state.processedEvents.get(event.event_id);
      if (existing) return { ...existing, status: "DUPLICATE" };
      if (event.kind === "TRIP_START") {
        state.trips.set(event.trip_id, { shiftId: event.shift_id, direction: event.direction, started_at: iso(event.occurred_at), ended: false });
      } else if (event.kind === "TRIP_END") {
        const trip = state.trips.get(event.trip_id);
        if (trip) trip.ended = true;
      }
      const ack = {
        event_id: event.event_id,
        status: "ACCEPTED" as const,
        scan: event.kind === "SCAN" ? judge(state, event) : null,
        reject_code: null,
      };
      state.processedEvents.set(event.event_id, ack);
      return ack;
    }),
  };
}

export const posEndpoints: Endpoint[] = [
  { method: "POST", pattern: "/api/v1/pos/devices/challenge", roles: [], handle: ({ state, body }) => deviceChallenge(state, body.public_key) },
  { method: "POST", pattern: "/api/v1/pos/auth/login", roles: [], handle: login },
  { method: "POST", pattern: "/api/v1/pos/devices/enrollments/{enrollment_id}/claim", roles: [], handle: claim },
  {
    method: "GET",
    pattern: "/api/v1/pos/shifts/assignments",
    roles: CREW,
    handle: ({ state, auth }) => ({ items: todayAssignments(state, auth.user.id).map((a) => shiftAssignment(state, a.id, auth.user.id)) }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/shifts/open",
    roles: CREW,
    handle: ({ state, body, auth }) => {
      const assignment = shiftAssignment(state, str(body.assignment_id), auth.user.id);
      if (openShiftOf(state, auth.user.id)) fail(409, "SHIFT_ALREADY_OPEN", "Đang có ca mở, phải kết ca trước.");
      const n = state.shifts.filter((s) => s.id.startsWith("shift-mock-")).length + 1;
      const shift: MockShift = {
        id: `shift-mock-${String(n).padStart(3, "0")}`,
        slip_code: `CA-${vnDay().replace(/-/g, "")}-${String(n).padStart(3, "0")}`,
        user_id: auth.user.id,
        company_id: auth.user.company_id!,
        role: "CREW",
        duty: assignment.duty,
        route_id: assignment.route.id,
        vehicle_plate: assignment.vehicle_plate,
        device_name: "POS-08-01",
        assignment_id: assignment.id,
        opened_at: iso(),
        closed_at: null,
        device_last_seen: now(),
        status: "OPEN",
        force_closed: false,
        expected_cash: 0,
        ticket_count: 0,
        received: null,
        resolved: null,
      };
      state.shifts.push(shift);
      return posShift(state, shift);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/pos/shifts/current",
    roles: CREW,
    handle: ({ state, auth }) => {
      const shift = openShiftOf(state, auth.user.id);
      const open = [...state.trips].find(([, t]) => t.shiftId === shift?.id && !t.ended);
      return {
        shift: shift?.assignment_id ? posShift(state, shift) : null,
        open_trip: open ? { id: open[0], direction: open[1].direction, started_at: open[1].started_at } : null,
      };
    },
  },
  { method: "GET", pattern: "/api/v1/pos/reference", roles: CREW, handle: reference },
  { method: "POST", pattern: "/api/v1/pos/events/sync", roles: CREW, syncToken: true, handle: sync },
  {
    method: "POST",
    pattern: "/api/v1/pos/devices/sync-token",
    roles: [],
    handle: ({ state, body }) => {
      const key = checkProof(state, body);
      const device = state.devices.find((d) => d.id === state.deviceKeys.get(key));
      if (!device || (device.status !== "REVOKED" && device.status !== "SUSPENDED")) {
        fail(403, "DEVICE_PROOF_INVALID", "Chỉ máy đã bị thu hồi hoặc đang tạm khóa mới gửi bù được.");
      }
      const cutoff = device.status === "REVOKED" ? (device.revoked_at ?? iso()) : (device.suspended_at ?? iso());
      return {
        sync_token: `mock-sync|${device.id}`,
        expires_in: 300,
        revoked_at: cutoff,
        suspended_at: device.suspended_at ?? null,
        device_status: device.status,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/shifts/{shift_id}/close",
    roles: CREW,
    handle: ({ state, params, body, auth }) => {
      const shift = state.shifts.find((s) => s.id === params.shift_id && s.user_id === auth.user.id) ?? notFound("Ca");
      if (shift.status !== "OPEN") fail(409, "SHIFT_ALREADY_CLOSED", "Ca đã kết.");
      if (Number(body.pending_count) > 0) fail(409, "SHIFT_EVENTS_PENDING", `Còn ${body.pending_count} lượt chưa gửi.`);
      shift.status = "CLOSED";
      shift.closed_at = iso();
      return {
        shift_id: shift.id,
        slip_code: shift.slip_code,
        user_name: auth.user.full_name ?? "",
        route: getRouteRef(shift.route_id),
        vehicle_plate: shift.vehicle_plate,
        opened_at: shift.opened_at,
        closed_at: shift.closed_at,
        cash_to_hand_in: shift.expected_cash,
        counts: state.shiftCounts.get(shift.id) ?? {},
        trip_count: [...state.trips.values()].filter((t) => t.shiftId === shift.id).length,
      };
    },
  },
];
