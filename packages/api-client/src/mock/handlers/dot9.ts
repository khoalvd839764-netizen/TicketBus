import type {
  CounterCardReturnPreviewResponse,
  CounterCardReturnResponse,
  CounterCustomerLookupResponse,
  CounterIssueQuoteResponse,
  CounterPendingHandoverItem,
  CounterReceiveCashResponse,
  CounterShiftInfo,
  CounterTopupSuggestionsResponse,
  ExitReaderScheduleResponse,
  ExitReaderSyncResponse,
  ExitReaderTapResponse,
} from "../../types/dot9";
import { created, fail, Reply, type Endpoint } from "../core";
import { issueSession } from "./auth";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MOCK_COUNTER_COLLECTIONS = [
  {
    company_id: "comp-samco",
    company_name: "CTCP Xe khách Sài Gòn (SaigonBus)",
    cash_topup: 650000,
    card_deposit: 80000,
    card_refund: 20000,
    net_collected: 710000,
  },
  {
    company_id: "comp-htx",
    company_name: "CTCP Xe khách Phương Trang (FUTA Bus Lines)",
    cash_topup: 240000,
    card_deposit: 40000,
    card_refund: 0,
    net_collected: 280000,
  },
];

let mockCounterShift: CounterShiftInfo | null = null;

/** Gửi lại cùng Idempotency-Key: trả đúng kết quả lần đầu, như server. */
const mockReplies = new Map<string, { body: string; reply: unknown }>();
function replayable<T>(headers: Record<string, string>, body: unknown, run: () => T): T {
  const key = headers["idempotency-key"];
  if (!key) return run();
  const sent = JSON.stringify(body);
  const seen = mockReplies.get(key);
  if (seen && seen.body !== sent) fail(409, "IDEMPOTENCY_KEY_REUSED", "Mã chống trùng đã dùng cho nội dung khác.");
  if (seen) return seen.reply as T;
  const reply = run();
  mockReplies.set(key, { body: sent, reply });
  return reply;
}
const mockPendingHandovers: CounterPendingHandoverItem[] = [
  {
    id: "shift-closed-pos-1",
    slip_code: "CA-DEMO01",
    role: "CREW",
    staff_name: "Nguyễn Minh Quân",
    route_ref: "150",
    vehicle_plate: "51B-150.01",
    opened_at: new Date(Date.now() - 8 * 3600_000).toISOString(),
    closed_at: new Date(Date.now() - 1800_000).toISOString(),
    force_closed: false,
  },
];

export const dot9Endpoints: Endpoint[] = [
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/counter-collections/export",
    roles: ["ADMIN", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"],
    handle: () => new Reply("PK mock counter-collections", 200, XLSX),
  },
  {
    method: "GET",
    pattern: "/api/v1/admin/reports/counter-collections",
    roles: ["ADMIN", "MANAGER:CENTER_CARE", "MANAGER:COMPANY"],
    handle: ({ auth, query }) => {
      const requested = query.get("company_id");
      const scoped = auth.has("MANAGER:COMPANY")
        ? MOCK_COUNTER_COLLECTIONS.filter((r) => r.company_id === auth.user.company_id)
        : requested
          ? MOCK_COUNTER_COLLECTIONS.filter((r) => r.company_id === requested)
          : MOCK_COUNTER_COLLECTIONS;
      return {
        from_date: query.get("from_date") ?? "2026-12-01",
        to_date: query.get("to_date") ?? "2026-12-23",
        items: scoped,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/devices/challenge",
    roles: [],
    handle: () => ({
      challenge_id: "ch-counter-mock-1",
      nonce: "nonce-counter-mock-1",
      expires_in: 120,
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/auth/login",
    roles: [],
    handle: ({ body, state }) => {
      const cashier = state.users.find(
        (u) => u.username === body.username && u.roles.some((r) => r.role === "CASHIER"),
      );
      return {
      access_token: "mock-counter-access",
      refresh_token: "mock-counter-refresh",
      token_type: "bearer",
      device_status: "ACTIVE",
      status: "ACTIVE",
      ...(cashier ? issueSession(state, cashier, "counter", "Quầy chính") : {}),
      hmac_key: "bW9jay1obWFjLWtleS0zMi1ieXRlcy0wMDAwMDAwMDA=",
      user: {
        id: "user-cashier-mock",
        username: String(body.username ?? "cashier"),
        full_name: "Thu ngân thử",
        company_id: "comp-mock-a",
      },
      device: {
        id: "dev-counter-01",
        name: "Quầy chính",
        kind: "COUNTER",
        status: "ACTIVE",
        company_name: "Đơn vị thử",
      },
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/counter/shifts/current",
    roles: ["CASHIER"],
    handle: () =>
      mockCounterShift
        ? {
            shift: {
              ...mockCounterShift,
              counter_location: "Quầy thử",
              breakdown: { cash_topup: 0, card_deposit: 0, refunds: 0, handover_received: 0, handover_count: 0 },
            },
            assignment: null,
          }
        : {
            shift: null,
            assignment: {
              start_at: new Date().toISOString(),
              end_at: new Date(Date.now() + 8 * 3600_000).toISOString(),
              counter_location: "Quầy thử",
            },
          },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/shifts/open",
    roles: ["CASHIER"],
    handle: ({ body }) => {
      const opening = Number(body.opening_cash ?? 0);
      mockCounterShift = {
        id: "counter-shift-mock-1",
        slip_code: "CQ-MOCK01",
        status: "OPEN",
        opened_at: new Date().toISOString(),
        opening_cash: opening,
        cash_collected: opening,
        device_id: "dev-counter-01",
      };
      return created(mockCounterShift);
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/shifts/{id}/close",
    roles: ["CASHIER"],
    handle: ({ params }) => {
      const closedAt = new Date().toISOString();
      mockCounterShift = null;
      return {
        id: params.id,
        slip_code: "CQ-MOCK01",
        status: "CLOSED",
        opened_at: new Date(Date.now() - 3600_000).toISOString(),
        closed_at: closedAt,
        receipt_note: "Phiếu bàn giao không in số tiền phải nộp; người nhận phải tự đếm trước khi xác nhận.",
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/counter/shifts/pending-handover",
    roles: ["CASHIER"],
    handle: () => ({ items: mockPendingHandovers }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/shifts/{id}/receive-cash",
    roles: ["CASHIER"],
    handle: ({ params, body, headers }): CounterReceiveCashResponse =>
      replayable(headers, body, () => {
      const received = Number(body.received_cash ?? 0);
      const expected = 70_000;
      const diff = received - expected;
      if (mockCounterShift) mockCounterShift.cash_collected += received;
      return {
        id: params.id,
        slip_code: "CA-DEMO01",
        status: diff === 0 ? "RECONCILED" : "DISCREPANCY",
        received_cash: received,
        expected_cash: expected,
        difference: diff,
        force_closed: false,
        chain_flag_open: false,
        counter_shift_cash: mockCounterShift?.cash_collected ?? received,
      };
      }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/customers/otp/request",
    roles: ["CASHIER"],
    handle: ({ body }) => ({
      challenge_id: "otp-counter-mock-1",
      phone: String(body.phone ?? ""),
      expires_in: 300,
      dev_otp: "654321",
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/customers/otp/verify",
    roles: ["CASHIER"],
    handle: ({ body }) => ({
      verified: true,
      challenge_id: String(body.challenge_id ?? ""),
      phone: "0910000001",
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/customers/lookup",
    roles: ["CASHIER"],
    handle: ({ body }): CounterCustomerLookupResponse => {
      const reason = String(body.reason ?? "");
      if (!reason) fail(422, "REASON_REQUIRED", "Bắt buộc chọn lý do tra cứu.");
      if (typeof body.qr === "string" && body.qr.trim()) {
        const qr = body.qr.trim();
        if (qr === "TB1:EXPIRED") fail(400, "QR_EXPIRED", "Mã QR động đã hết hạn. Vui lòng yêu cầu khách mở lại mã mới.");
        if (qr === "TB1:REVOKED") fail(400, "DEVICE_CERT_REVOKED", "Chứng chỉ thiết bị của mã QR này đã bị thu hồi.");
        if (!qr.startsWith("TB1:") || qr.length < 8) {
          fail(400, "QR_INVALID", "Không xác thực được mã QR động của khách. Vui lòng yêu cầu khách mở lại mã.");
        }
      }
      const isComplaint = reason === "COMPLAINT";
      if (reason === "TOPUP" && body.phone && !body.otp_challenge_id && !body.qr) {
        return { user_id: "user-pax-ok", short_name: "T. Bảo", limited_view: true, recent_trips: null };
      }
      return {
        user_id: "user-pax-ok",
        short_name: "T. Bảo",
        phone: "0910000001",
        status: "ACTIVE",
        balance: 280_000,
        debt_balance: 0,
        concession_type: "NONE",
        concession_valid_until: null,
        cards: [
          {
            id: "card-mock-1",
            uid: String(body.card_uid ?? "NFC-DEMO-01"),
            card_type: "STANDARD",
            deposit_amount: 20_000,
            status: "ACTIVE",
            is_managed: false,
            locked_at: null,
          },
        ],
        passes: [],
        recent_trips: isComplaint
          ? [
              {
                id: "scan-mock-1",
                scanned_at: new Date().toISOString(),
                route_ref: "150",
                route_name: "Chợ Lớn – Ngã ba Tân Vạn",
                method: "NFC",
                board_stop_seq: 1,
                exit_stop_seq: 4,
                fare_paid: 5_000,
                fare_charged: 15_000,
                fare_rule_applied: "MAX_BAND",
              },
            ]
          : null,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/wallet/topup-suggestions",
    roles: ["CASHIER"],
    handle: ({ body }): CounterTopupSuggestionsResponse => {
      const common = { user_id: "user-pax-ok", min_topup: 10_000, min_boarding_balance: 15_000 };
      const suggested_amounts = [15_000, 50_000, 100_000, 200_000];
      if (!body.card_uid && !body.otp_challenge_id) return { ...common, limited_view: true, suggested_amounts };
      const amount = Number(body.amount ?? 0);
      return {
        ...common,
        limited_view: false,
        balance: 10_000,
        debt_balance: 0,
        low_balance_warning: true,
        suggested_amounts,
        ...(amount > 0 ? { preview_debt_repaid: 0, preview_balance_after: 10_000 + amount } : {}),
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/wallet/cash-topup",
    roles: ["CASHIER"],
    handle: ({ body, headers }) =>
      replayable(headers, body, () => {
        const amt = Number(body.amount ?? 0);
        if (amt < 10_000) fail(422, "MINIMUM_AMOUNT", "Số tiền nạp tối thiểu 10.000đ.");
        if (mockCounterShift) mockCounterShift.cash_collected += amt;
        const limited = !body.card_uid && !body.otp_challenge_id;
        return {
          idempotent: false,
          transaction_id: "tx-mock-topup-1",
          amount: amt,
          limited_view: limited,
          ...(limited ? {} : { debt_repaid: 0, balance: 10_000 + amt, debt_balance: 0 }),
          shift_id: mockCounterShift?.id ?? "counter-shift-mock-1",
          shift_cash: mockCounterShift?.cash_collected ?? amt,
        };
      }),
  },
  {
    method: "GET",
    pattern: "/api/v1/counter/cards/{id}/return-preview",
    roles: ["CASHIER"],
    handle: ({ params, query }): CounterCardReturnPreviewResponse => {
      const damaged = query.get("card_damaged") === "true";
      const deposit = damaged ? 0 : 20_000;
      const balance = 280_000;
      const shiftCash = mockCounterShift?.cash_collected ?? 250_000;
      const limit = 200_000;
      const insufficient = deposit > 0 && shiftCash < deposit;
      const refundable = Math.max(0, deposit + balance);
      const payout = insufficient ? 0 : Math.min(refundable, limit, shiftCash);
      const depPaid = Math.min(deposit, payout);
      const balPaid = Math.max(0, payout - depPaid);
      return {
        card_id: params.id,
        card_uid: "NFC-MOCK-01",
        deposit_amount: 20_000,
        deposit_eligible: deposit,
        balance,
        debt_balance: 0,
        card_damaged: damaged,
        shift_cash: shiftCash,
        refund_limit: limit,
        insufficient_shift_cash: insufficient,
        refundable_total: refundable,
        deposit_refunded: depPaid,
        balance_refunded: balPaid,
        total_paid_out: payout,
        kept_in_wallet: Math.max(0, balance - balPaid),
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/{id}/return",
    roles: ["CASHIER"],
    handle: ({ params, body, headers }): CounterCardReturnResponse =>
      replayable(headers, body, () => {
      if (!body.customer_consent) fail(400, "CONSENT_REQUIRED", "Cần khách hàng đồng ý trước khi trả thẻ.");
      const damaged = Boolean(body.card_damaged);
      const deposit = damaged ? 0 : 20_000;
      const balance = 280_000;
      const shiftCash = mockCounterShift?.cash_collected ?? 250_000;
      const limit = 200_000;
      const payout = Math.min(deposit + balance, limit, shiftCash);
      const depPaid = Math.min(deposit, payout);
      const balPaid = Math.max(0, payout - depPaid);
      const kept = Math.max(0, balance - balPaid);
      if (
        (body.expected_total_paid_out !== undefined && Number(body.expected_total_paid_out) !== payout) ||
        (body.expected_kept_in_wallet !== undefined && Number(body.expected_kept_in_wallet) !== kept)
      ) {
        fail(409, "RETURN_PREVIEW_CHANGED", "Số tiền hoàn đã thay đổi, vui lòng xác nhận lại.");
      }
      return {
        idempotent: false,
        card_id: params.id,
        status: "RETURNED",
        deposit_refunded: depPaid,
        balance_refunded: balPaid,
        total_paid_out: payout,
        kept_in_wallet: kept,
        refund_limit: limit,
        shift_cash: Math.max(0, shiftCash - payout),
      };
      }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/issue-quote",
    roles: ["CASHIER"],
    handle: ({ body }): CounterIssueQuoteResponse => {
      const topup = Number(body.initial_topup ?? 0);
      return { deposit_amount: 20_000, initial_topup: topup, total_due: 20_000 + topup, min_topup: 10_000, topup_options: [20_000, 50_000] };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/issue",
    roles: ["CASHIER"],
    handle: ({ body, headers }) =>
      replayable(headers, body, () => {
        const topup = Number(body.initial_topup ?? 0);
        if (mockCounterShift) mockCounterShift.cash_collected += 20_000 + topup;
        return created({
          idempotent: false,
          card_id: "card-mock-new",
          card_uid: String(body.card_uid ?? ""),
          user_id: "user-pax-ok",
          deposit_amount: 20_000,
          initial_topup: topup,
          total_collected: 20_000 + topup,
          balance: topup,
          shift_id: mockCounterShift?.id ?? "counter-shift-mock-1",
          shift_cash: mockCounterShift?.cash_collected ?? 20_000 + topup,
          guide_slip: true,
        });
      }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/{id}/report-lost",
    roles: ["CASHIER"],
    handle: ({ params, body }) => {
      if (!body.otp_challenge_id && !/^\d{12}$/.test(String(body.cccd_number ?? ""))) fail(422, "VALIDATION_ERROR", "Cần mã OTP hoặc số CCCD 12 số.");
      return { card_id: params.id, status: "LOCKED", locked_at: new Date().toISOString() };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/{id}/reissue",
    roles: ["CASHIER"],
    handle: ({ params, body, headers }) =>
      replayable(headers, body, () => {
        if (mockCounterShift) mockCounterShift.cash_collected += 20_000;
        return created({
          idempotent: false,
          old_card_id: params.id,
          new_card_id: "card-mock-reissued",
          new_card_uid: String(body.new_card_uid ?? ""),
          deposit_amount: 20_000,
          balance: 280_000,
          shift_cash: mockCounterShift?.cash_collected ?? 20_000,
          guide_slip: true,
        });
      }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/{id}/replace",
    roles: ["CASHIER"],
    handle: ({ params, body, headers }) =>
      replayable(headers, body, () => ({
        idempotent: false,
        old_card_id: params.id,
        new_card_id: "card-mock-replaced",
        new_card_uid: String(body.new_card_uid ?? ""),
        deposit_amount: 20_000,
        ledger_entries: 0,
        guide_slip: true,
      })),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/concession-applications",
    roles: ["CASHIER"],
    handle: ({ body }) => created({ id: "app-mock-1", user_id: String(body.user_id ?? ""), status: "SUBMITTED" }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/elderly/verify-cccd",
    roles: ["CASHIER"],
    handle: ({ body }) => ({
      user_id: String(body.user_id ?? ""),
      concession_type: "ELDERLY",
      age: 67,
      birth_year: 1959,
      preview: Boolean(body.preview),
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/complaints",
    roles: ["CASHIER"],
    handle: ({ body }) =>
      created({
        id: "complaint-mock-1",
        status: "OPEN",
        channel: "COUNTER",
        reason: String(body.reason ?? "OTHER"),
        scan_count: Array.isArray(body.scan_log_ids) ? body.scan_log_ids.length : 0,
      }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/exit-reader/challenge",
    roles: [],
    handle: () => ({ challenge_id: "ch-exit-mock-1", nonce: "nonce-exit-mock-1", expires_in: 120 }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/exit-reader/auth",
    roles: [],
    handle: () => ({
      access_token: "mock-exit-access",
      token_type: "bearer",
      device: {
        id: "dev-exit-01",
        name: "Đầu đọc sau",
        kind: "EXIT_READER",
        vehicle_plate: "51B-150.01",
        company_id: "comp-mock-a",
        certificate: "mock-cert",
      },
      hmac_key: "bW9jay1obWFjLWtleS0zMi1ieXRlcy0wMDAwMDAwMDA=",
      event_chain: { last_seq: 0, last_hmac_hex: null },
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/exit-reader/sync",
    roles: [],
    handle: ({ body }): ExitReaderSyncResponse => {
      const events = Array.isArray(body.events) ? body.events : [];
      return {
        processed: events.length,
        results: events.map((ev: { event_id?: string; stop_seq?: number }) => ({
          event_id: ev.event_id ?? null,
          status: "ACCEPTED",
          reject_code: null,
          result: "GREEN",
          mode: "ONLINE",
          message: "Đã đồng bộ lượt xuống",
          stop_seq: ev.stop_seq ?? null,
          refund_amount: 0,
        })),
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/exit-reader/positions",
    roles: [],
    handle: () => ({ ok: true }),
  },
  {
    method: "GET",
    pattern: "/api/v1/pos/exit-reader/schedule",
    roles: [],
    handle: (): ExitReaderScheduleResponse => ({
      date: new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10),
      server_time: new Date().toISOString(),
      server_keys: [],
      items: [
        {
          route_id: "route-150",
          route_ref: "150",
          route_name: "Bến xe Chợ Lớn – Ngã ba Tân Vạn",
          direction: "OUT",
          fare_mode: "STOP_COUNT",
          exit_methods: ["APP", "READER"],
          vehicle_plate: "51B-150.01",
          reader_enabled: true,
          accept_until: null,
          start_at: new Date(Date.now() - 3600_000).toISOString(),
          end_at: new Date(Date.now() + 4 * 3600_000).toISOString(),
          running_trip_id: "trip-mock-1",
          planned_trips: [],
          stops: [
            { direction: "OUT", seq: 1, name: "Bến xe Chợ Lớn", lat: 10.7515, lng: 106.6515 },
            { direction: "OUT", seq: 2, name: "Đại học Sư phạm", lat: 10.7613, lng: 106.6822 },
          ],
        },
      ],
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/exit-reader/tap",
    roles: [],
    handle: ({ body }): ExitReaderTapResponse => ({
      event_id: String(body.event_id ?? "evt-exit-1"),
      result: "GREEN",
      message: "Đã ghi nhận xuống · Đi 6 trạm · Hoàn 5.000đ",
      mode: "ONLINE",
      stop_seq: Number(body.stop_seq ?? 7),
      stops_traveled: 6,
      refund_amount: 5_000,
    }),
  },
];
