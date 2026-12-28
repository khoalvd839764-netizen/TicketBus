import { created, fail, type Endpoint } from "../core";
import { getRouteDetail, SEED_ROUTES } from "../routes";
import { walletOf } from "../state";
import type {
  PassengerProfile,
  ActiveTrip,
  ChildPass,
  ConcessionApplication,
  ExitConfirmResult,
  FarePreview,
  PassOption,
  PassengerCard,
  PassengerComplaint,
  PassengerNotification,
  PassengerPass,
  PhoneOnlyExitReport,
  PublicStops,
  RouteCrowding,
} from "../../types";

const mockOwnedCards: PassengerCard[] = [
  {
    id: "card-own-1",
    uid: "TB-NFC-001042",
    card_type: "STANDARD",
    status: "ACTIVE",
    owner_user_id: "user-pax-ok",
    managed_by_user_id: null,
    deposit_amount: 20000,
    expiry_date: "2029-12-31",
    issued_at: "2026-01-15T03:00:00Z",
    locked_at: null,
  },
];

export const mockManagedCards: PassengerCard[] = [
  {
    id: "card-mgd-1",
    uid: "TB-NFC-008819",
    card_type: "CONCESSION",
    status: "ACTIVE",
    owner_user_id: "user-relative-1",
    owner_name: "Người thân (mẫu)",
    managed_by_user_id: "user-pax-ok",
    deposit_amount: 20000,
    expiry_date: "2027-09-30",
    issued_at: "2026-09-01T02:00:00Z",
    locked_at: null,
  },
];

const mockPassOptions: PassOption[] = [
  { id: "pp-day", kind: "DAY", name: "Vé ngày", price: 20000, fare_group_id: null, activate_days: 30, requires_route: false },
  { id: "pp-week", kind: "WEEK", name: "Vé tuần", price: 90000, fare_group_id: null, activate_days: 30, requires_route: false },
  { id: "pp-month-route", kind: "MONTH_ROUTE", name: "Vé tháng 1 tuyến", price: 150000, fare_group_id: "fg-noi-thanh", activate_days: 30, requires_route: true },
  { id: "pp-month-all", kind: "MONTH_ALL", name: "Vé tháng liên tuyến", price: 300000, fare_group_id: null, activate_days: 30, requires_route: false },
];

const mockPasses: PassengerPass[] = [];
const mockExitIds = new Set<string>();
const mockPassKeys = new Map<string, PassengerPass>();
const mockChildren: ChildPass[] = [];
const mockApplications: ConcessionApplication[] = [];
const mockComplaints: PassengerComplaint[] = [];
const mockNotifications: PassengerNotification[] = [
  {
    id: "notif-1",
    kind: "INFO",
    title: "Chào mừng đến TicketBus",
    body: "Bạn có thể xem trước giá, mua vé kỳ và xác nhận xuống xe trực tiếp trên ứng dụng.",
    data: null,
    created_at: new Date().toISOString(),
    read_at: null,
  },
  {
    id: "notif-2",
    kind: "FARE_CHANGE",
    title: "Thay đổi giá vé",
    body: "Tuyến 150: giá vé đổi từ 7.000đ thành 8.000đ từ 01/01/2027.",
    data: { audience: "PASSENGER", phase: "APPROVED", effective_from: "2027-01-01" },
    created_at: new Date().toISOString(),
    read_at: null,
  },
];

export const unreadNotifications = () => mockNotifications.filter((n) => !n.read_at).length;

/** Tài khoản giả lập `user-pax-ok` đã được duyệt HSSV; tài khoản khác chưa có ưu đãi. */
export const mockConcession = (userId: string): PassengerProfile["concession"] =>
  userId === "user-pax-ok"
    ? { kind: "STUDENT", since: "2026-10-05T08:00:00+07:00", until: "2027-09-30", school: "Đại học Bách khoa TP.HCM", school_year: "2026-2027" }
    : null;

const mockStaffNotifications: PassengerNotification[] = [
  {
    id: "notif-staff-1",
    kind: "ROUTE_CHANGE",
    title: "Thay đổi tuyến 150",
    body: "Tuyến 150: tên tuyến đổi từ “Bến xe Chợ Lớn - Ngã ba Tân Vạn” thành “Chợ Lớn - Tân Vạn” từ 01/01/2027.",
    data: { audience: "STAFF", phase: "APPROVED", effective_from: "2027-01-01" },
    created_at: new Date().toISOString(),
    read_at: null,
  },
];

const mockActiveTrip: { current: ActiveTrip | null } = {
  current: null,
};

export const m2Endpoints: Endpoint[] = [
  // N2: Thẻ của tôi & thẻ quản lý hộ
  {
    method: "GET",
    pattern: "/api/v1/passenger/cards",
    roles: ["PASSENGER"],
    handle: ({ state }) => ({
      owned: mockOwnedCards,
      managed: mockManagedCards.map((card) => {
        const wallet = walletOf(state, card.owner_user_id);
        return { ...card, balance: wallet.balance, debt_balance: wallet.debt };
      }),
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/cards/{card_id}/report-lost/otp",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const card = [...mockOwnedCards, ...mockManagedCards].find((c) => c.id === params.card_id);
      if (!card) fail(404, "NOT_FOUND", "Không tìm thấy thẻ.");
      return {
        challenge_id: "otp-report-lost-mock",
        otp_challenge_id: "otp-report-lost-mock",
        expires_in: 300,
        resend_after: 60,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/cards/{card_id}/report-lost",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const card = [...mockOwnedCards, ...mockManagedCards].find((c) => c.id === params.card_id);
      if (!card) fail(404, "NOT_FOUND", "Không tìm thấy thẻ.");
      card.status = "LOCKED";
      card.locked_at = new Date().toISOString();
      return card;
    },
  },

  // BE05 bổ sung cho Web Admin
  {
    method: "POST",
    pattern: "/api/v1/admin/users/{user_id}/reveal-phone",
    roles: ["ADMIN", "MANAGER:CENTER_CARE", "MANAGER:COMPANY", "IT"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { reason?: string };
      if (!b.reason || !b.reason.trim()) fail(422, "VALIDATION_ERROR", "Cần nhập lý do xem số điện thoại.");
      return { phone: "0901234567" };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/review-flags/{flag_id}/hold-and-notify",
    roles: ["MANAGER:CENTER_CARE"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { note?: string };
      if (!b.note || !b.note.trim()) fail(422, "VALIDATION_ERROR", "Cần nhập ghi chú thông báo.");
      return { ok: true, status: "CONFIRMED" };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/admin/shifts/{shift_id}/notify-discrepancy",
    roles: ["MANAGER:COMPANY"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { note?: string };
      if (!b.note || !b.note.trim()) fail(422, "VALIDATION_ERROR", "Cần nhập nội dung thông báo.");
      return { ok: true, notified_count: 1 };
    },
  },

  // BE07: Xem trước giá & độ đông (công khai)
  {
    method: "GET",
    pattern: "/api/v1/passenger/public/stops",
    roles: [],
    handle: () => {
      const stops: PublicStops["stops"] = [];
      const stopIndex = new Map<string, number>();
      const routes: Record<string, number[]> = {};
      for (const r of SEED_ROUTES) {
        const ids: number[] = [];
        const seen = new Set<number>();
        for (const d of r.directions) {
          for (const s of d.stops) {
            const key = `${s.name}|${s.lat}|${s.lng}`;
            let idx = stopIndex.get(key);
            if (idx === undefined) {
              idx = stops.length;
              stopIndex.set(key, idx);
              stops.push({ name: s.name, lat: s.lat, lng: s.lng });
            }
            if (!seen.has(idx)) {
              seen.add(idx);
              ids.push(idx);
            }
          }
        }
        routes[r.id] = ids;
      }
      return { stops, routes } satisfies PublicStops;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/public/fare-preview",
    roles: [],
    handle: ({ query }) => {
      const routeId = query.get("route_id") ?? "route-150";
      const route = getRouteDetail(routeId);
      if (!route) fail(404, "NOT_FOUND", "Không tìm thấy tuyến.");
      const fromSeq = Number(query.get("from_seq") ?? "1");
      const toSeq = Number(query.get("to_seq") ?? "10");
      const stopsCount = Math.max(1, Math.abs(toSeq - fromSeq));
      const fareByStops =
        route.fare_mode === "STOP_COUNT"
          ? stopsCount <= 5
            ? 5000
            : stopsCount <= 15
              ? 7000
              : stopsCount <= 25
                ? 10000
                : 15000
          : route.listed_fare;
      const body: FarePreview = {
        route: { id: route.id, ref: route.ref, name: route.name },
        fare_mode: route.fare_mode,
        direction: (query.get("direction") === "BACK" ? "BACK" : "OUT"),
        from_seq: fromSeq,
        to_seq: toSeq,
        stops_count: stopsCount,
        max_fare: route.listed_fare,
        fare_by_stops: fareByStops,
        off_peak_percent: 0,
        concession: "NONE",
        final_fare: fareByStops,
        rule_applied: route.fare_mode === "STOP_COUNT" ? "STOP_BAND" : "BASE",
        exit_methods: route.exit_methods,
        lines: [{ label: "Giá vé theo số trạm", amount: fareByStops }],
      };
      return body;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/public/routes/{route_id}/crowding",
    roles: [],
    handle: ({ params }) => {
      const body: RouteCrowding = {
        route_id: params.route_id,
        level: "LOW",
        label: "Thoáng",
        occupancy_pct: 30,
        updated_at: new Date().toISOString(),
      };
      return body;
    },
  },

  // BE07: Vé kỳ
  {
    method: "GET",
    pattern: "/api/v1/passenger/passes/options",
    roles: ["PASSENGER"],
    handle: () => ({ items: mockPassOptions }),
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/passes",
    roles: ["PASSENGER"],
    handle: () => ({ items: mockPasses, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/passes",
    roles: ["PASSENGER"],
    handle: ({ body, headers }) => {
      const b = (body ?? {}) as { kind: PassengerPass["kind"]; route_id?: string | null };
      const key = headers["idempotency-key"];
      if (!key) fail(400, "IDEMPOTENCY_KEY_REQUIRED", "Bắt buộc gửi Idempotency-Key khi mua vé kỳ.");
      const bought = mockPassKeys.get(key);
      if (bought) return bought;
      const opt = mockPassOptions.find((o) => o.kind === b.kind);
      if (!opt) fail(422, "INVALID_PASS_KIND", "Loại vé kỳ không hợp lệ.");
      if (opt.requires_route && !b.route_id) fail(422, "ROUTE_REQUIRED", "Vé tháng 1 tuyến bắt buộc chọn tuyến.");
      const pass: PassengerPass = {
        id: `pass-${Date.now()}`,
        kind: opt.kind,
        price: opt.price,
        status: "NOT_ACTIVATED",
        purchased_at: new Date().toISOString(),
        activated_at: null,
        activate_before: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        valid_until: null,
        cancelled_at: null,
        fare_group_id: opt.fare_group_id,
        route_ids: b.route_id ? [b.route_id] : [],
        route_refs: [],
      };
      mockPasses.unshift(pass);
      mockPassKeys.set(key, pass);
      return created(pass);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/passes/{pass_id}/cancel",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const p = mockPasses.find((x) => x.id === params.pass_id);
      if (!p) fail(404, "NOT_FOUND", "Không tìm thấy vé kỳ.");
      if (p.activated_at) fail(400, "PASS_ALREADY_ACTIVATED", "Vé đã kích hoạt, không thể hủy.");
      p.status = "CANCELLED";
      p.cancelled_at = new Date().toISOString();
      return p;
    },
  },

  // BE07: Chuyến đang đi & xác nhận xuống
  {
    method: "GET",
    pattern: "/api/v1/passenger/active-trip",
    roles: ["PASSENGER"],
    handle: () => ({ active_trip: mockActiveTrip.current }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/exit-confirm",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { exit_id?: string; scan_on_id?: string | null; signature?: string };
      const exitId = String(b.exit_id ?? "");
      if (!exitId) fail(422, "VALIDATION_ERROR", "Thiếu exit_id.");
      if (!b.signature) fail(422, "EXIT_SIGNATURE_INVALID", "Thiếu chữ ký của điện thoại.");
      if (!b.scan_on_id) {
        return {
          status: "PENDING_OFFLINE_ON",
          message: "Đã ghi nhận, chờ xe đồng bộ (mock).",
        } satisfies ExitConfirmResult;
      }
      const res: ExitConfirmResult = {
        duplicate: mockExitIds.has(exitId),
        scan_off_id: exitId,
        status: "REFUNDED",
        gps_check: "PHONE_ONLY",
        bus_distance_m: null,
        message: "Đã xác nhận xuống xe và hoàn chênh lệch (mock).",
        stop_off: { seq: 8, name: "Ngã tư Hàng Xanh" },
        stops_traveled: 7,
        original_fare: 15000,
        final_fare: 7000,
        refund_amount: 8000,
      };
      mockActiveTrip.current = null;
      mockExitIds.add(exitId);
      return res;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/trips/{scan_id}/rating",
    roles: ["PASSENGER"],
    handle: () => ({ ok: true }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/vehicle-positions",
    roles: ["CREW"],
    handle: () => ({ ok: true }),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/phone-only-exits",
    roles: ["MANAGER:CENTER_OPS", "ADMIN"],
    handle: ({ query }) => {
      const today = new Date().toISOString().slice(0, 10);
      const body: PhoneOnlyExitReport = {
        from_date: query.get("from_date") ?? today,
        to_date: query.get("to_date") ?? today,
        total_app_exits: 0,
        phone_only_exits: 0,
        phone_only_pct: 0,
        by_route: [],
      };
      return body;
    },
  },

  // BE13: eKYC giả lập, HSSV, trẻ em
  {
    method: "POST",
    pattern: "/api/v1/passenger/ekyc/verify",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { birth_year?: number; cccd_number?: string; qr_verified?: boolean; cccd_front_base64?: string | null };
      if (!/^\d{12}$/.test(b.cccd_number ?? "")) fail(422, "VALIDATION_ERROR", "Số CCCD phải đủ 12 chữ số.");
      const by = Number(b.birth_year ?? 1995);
      const age = new Date().getFullYear() - by;
      if (age >= 60 && !b.cccd_front_base64) fail(422, "CCCD_IMAGE_REQUIRED", "Cần ảnh mặt trước CCCD.");
      const auto = Boolean(b.qr_verified && b.cccd_front_base64);
      const concession = auto && age >= 60 ? "ELDERLY" : "NONE";
      return {
        ekyc_verified: auto,
        ekyc_status: auto ? "AUTO_APPROVED" : "PENDING_REVIEW",
        birth_year: by,
        concession,
        concession_label: concession === "ELDERLY" ? "Người cao tuổi" : null,
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/concession-applications",
    roles: ["PASSENGER"],
    handle: () => ({ items: mockApplications, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/concession-applications",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { school: string; school_year: string; document_base64?: string };
      if (!b.school || !b.school_year || !b.document_base64) fail(422, "VALIDATION_ERROR", "Vui lòng nhập trường, năm học và ảnh giấy tờ.");
      if (mockApplications.some((a) => a.status === "SUBMITTED")) fail(400, "APPLICATION_PENDING", "Bạn đã có hồ sơ HSSV đang chờ duyệt.");
      const app: ConcessionApplication = {
        id: `app-${Date.now()}`,
        user_id: "user-passenger-1",
        kind: "STUDENT",
        school: b.school,
        school_year: b.school_year,
        status: "SUBMITTED",
        reject_reason: null,
        created_at: new Date().toISOString(),
        reviewed_at: null,
        has_document: true,
        received_by: null,
        reviewed_by: null,
      };
      mockApplications.unshift(app);
      return created(app);
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/child-passes",
    roles: ["PASSENGER"],
    handle: () => ({ items: mockChildren, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/child-passes",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { display_name: string; birth_date: string };
      const child: ChildPass = {
        id: `child-${Date.now()}`,
        display_name: b.display_name,
        birth_date: b.birth_date,
        qr_version: 1,
        status: "ACTIVE",
        valid_until: `${Number(b.birth_date.slice(0, 4)) + 16}${b.birth_date.slice(4)}`,
        qr_payload: `TBC1:mock:${Date.now()}:1`,
        daily_limit: 4,
        remind_renew: false,
      };
      mockChildren.unshift(child);
      return created(child);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/child-passes/{id}/lock",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const c = mockChildren.find((x) => x.id === params.id);
      if (!c) fail(404, "NOT_FOUND", "Không tìm thấy mã trẻ em.");
      c.status = "LOCKED";
      return c;
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/child-passes/{id}/rotate",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const c = mockChildren.find((x) => x.id === params.id);
      if (!c) fail(404, "NOT_FOUND", "Không tìm thấy mã trẻ em.");
      c.qr_version += 1;
      c.status = "ACTIVE";
      c.qr_payload = `TBC1:mock:${c.id}:${c.qr_version}`;
      return c;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/notifications",
    roles: ["PASSENGER"],
    handle: () => ({ items: mockNotifications, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/notifications/{id}/read",
    roles: ["PASSENGER"],
    handle: ({ params }) => {
      const n = mockNotifications.find((x) => x.id === params.id);
      if (!n) fail(404, "NOT_FOUND", "Không tìm thấy thông báo.");
      n.read_at = new Date().toISOString();
      return n;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/staff/notifications",
    roles: ["CREW", "CASHIER"],
    handle: () => ({ items: mockStaffNotifications, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/staff/notifications/{id}/read",
    roles: ["CREW", "CASHIER"],
    handle: ({ params }) => {
      const n = mockStaffNotifications.find((x) => x.id === params.id);
      if (!n) fail(404, "NOT_FOUND", "Không tìm thấy thông báo.");
      n.read_at = new Date().toISOString();
      return n;
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/passenger/complaints",
    roles: ["PASSENGER"],
    handle: () => ({ items: mockComplaints, next_cursor: null }),
  },
  {
    method: "POST",
    pattern: "/api/v1/passenger/complaints",
    roles: ["PASSENGER"],
    handle: ({ body }) => {
      const b = (body ?? {}) as { reason: string; description: string; scan_ids: string[] };
      const c: PassengerComplaint = {
        id: `comp-${Date.now()}`,
        number: mockComplaints.length + 1001,
        reason: b.reason,
        description: b.description,
        status: "OPEN",
        reply: null,
        refund_amount: null,
        scan_ids: b.scan_ids ?? [],
        created_at: new Date().toISOString(),
        closed_at: null,
      };
      mockComplaints.unshift(c);
      return created(c);
    },
  },
];
