import type {
  CounterCardReturnResponse,
  CounterCustomerLookupResponse,
  CounterPendingHandoverItem,
  CounterReceiveCashResponse,
  CounterShiftInfo,
  CounterTopupSuggestionsResponse,
  ExitReaderScheduleItem,
  ExitReaderTapResponse,
} from "../../types/dot9";
import { created, fail, type Endpoint } from "../core";

let mockCounterShift: CounterShiftInfo | null = null;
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
    pattern: "/api/v1/counter/shifts/current",
    roles: ["CASHIER"],
    handle: () => ({ shift: mockCounterShift }),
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
    handle: ({ params, body }): CounterReceiveCashResponse => {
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
    },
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
      const isComplaint = reason === "COMPLAINT";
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
    handle: (): CounterTopupSuggestionsResponse => ({
      user_id: "user-pax-ok",
      balance: 10_000,
      debt_balance: 0,
      min_topup: 10_000,
      min_boarding_balance: 15_000,
      low_balance_warning: true,
      suggested_amounts: [15_000, 50_000, 100_000, 200_000],
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/wallet/cash-topup",
    roles: ["CASHIER"],
    handle: ({ body }) => {
      const amt = Number(body.amount ?? 0);
      if (amt < 10_000) fail(422, "MINIMUM_AMOUNT", "Số tiền nạp tối thiểu 10.000đ.");
      if (mockCounterShift) mockCounterShift.cash_collected += amt;
      return {
        idempotent: false,
        transaction_id: "tx-mock-topup-1",
        amount: amt,
        debt_repaid: 0,
        balance: 280_000 + amt,
        debt_balance: 0,
        shift_id: mockCounterShift?.id ?? "counter-shift-mock-1",
        shift_cash: mockCounterShift?.cash_collected ?? amt,
      };
    },
  },
  {
    method: "POST",
    pattern: "/api/v1/counter/cards/{id}/return",
    roles: ["CASHIER"],
    handle: ({ params, body }): CounterCardReturnResponse => {
      if (!body.customer_consent) fail(400, "CONSENT_REQUIRED", "Cần khách hàng đồng ý trước khi trả thẻ.");
      return {
        idempotent: false,
        card_id: params.id,
        status: "RETURNED",
        deposit_refunded: 20_000,
        balance_refunded: 180_000,
        total_paid_out: 200_000,
        kept_in_wallet: 100_000,
        refund_limit: 200_000,
        shift_cash: Math.max(0, (mockCounterShift?.cash_collected ?? 250_000) - 200_000),
      };
    },
  },
  {
    method: "GET",
    pattern: "/api/v1/pos/exit-reader/schedule",
    roles: ["PUBLIC"],
    handle: (): { items: ExitReaderScheduleItem[] } => ({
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
        },
      ],
    }),
  },
  {
    method: "POST",
    pattern: "/api/v1/pos/exit-reader/tap",
    roles: ["PUBLIC"],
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
