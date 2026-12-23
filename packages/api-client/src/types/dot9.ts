export type CounterLookupReason =
  | "TOPUP"
  | "CARD_ISSUE_REPLACE"
  | "REPORT_LOST"
  | "CARD_RETURN"
  | "CONCESSION"
  | "COMPLAINT";

export interface CounterShiftInfo {
  id: string;
  slip_code: string;
  status: "OPEN" | "CLOSED" | "RECONCILED" | "DISCREPANCY";
  opened_at: string;
  opening_cash: number;
  cash_collected: number;
  device_id: string;
}

export interface CounterLoginResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  user: {
    id: string;
    username: string;
    full_name: string | null;
    company_id: string;
  };
  device: {
    id: string;
    name: string | null;
    kind: "COUNTER";
    status: "ACTIVE";
  };
}

export interface CounterPendingHandoverItem {
  id: string;
  slip_code: string;
  role: "CREW" | "CASHIER";
  staff_name: string | null;
  route_ref: string | null;
  vehicle_plate: string | null;
  opened_at: string;
  closed_at: string | null;
  force_closed: boolean;
}

export interface CounterReceiveCashResponse {
  id: string;
  slip_code: string;
  status: "RECONCILED" | "DISCREPANCY";
  received_cash: number;
  expected_cash: number;
  difference: number;
  force_closed: boolean;
  chain_flag_open: boolean;
  counter_shift_cash: number;
}

export interface CounterCustomerLookupResponse {
  user_id: string;
  short_name: string;
  limited_view?: boolean;
  phone?: string;
  status?: string;
  balance?: number;
  debt_balance?: number;
  concession_type?: string | null;
  concession_valid_until?: string | null;
  cards?: Array<{
    id: string;
    uid: string;
    card_type: string;
    deposit_amount: number;
    status: string;
    is_managed: boolean;
    locked_at: string | null;
  }>;
  passes?: Array<{
    id: string;
    pass_type: string;
    status: string;
    valid_until: string | null;
  }>;
  recent_trips: Array<{
    id: string;
    scanned_at: string;
    route_ref: string | null;
    route_name: string | null;
    method: string;
    board_stop_seq: number | null;
    fare_charged: number;
    fare_rule_applied: string | null;
  }> | null;
}

export interface CounterTopupSuggestionsResponse {
  user_id: string;
  balance: number;
  debt_balance: number;
  min_topup: number;
  min_boarding_balance: number;
  low_balance_warning: boolean;
  suggested_amounts: number[];
}

export interface CounterCardReturnResponse {
  idempotent: boolean;
  card_id: string;
  status?: "RETURNED";
  deposit_refunded?: number;
  balance_refunded?: number;
  total_paid_out: number;
  kept_in_wallet?: number;
  refund_limit?: number;
  shift_cash?: number;
}

export interface ExitReaderScheduleItem {
  route_id: string;
  route_ref: string;
  route_name: string;
  direction: "OUT" | "BACK";
  fare_mode: "FLAT" | "STOP_COUNT";
  exit_methods: string[];
  vehicle_plate: string;
  reader_enabled: boolean;
}

export interface ExitReaderTapRequest {
  event_id: string;
  method: "QR" | "NFC";
  card_uid?: string | null;
  qr_token?: string | null;
  stop_seq: number;
  scanned_at?: string | null;
  lat?: number | null;
  lng?: number | null;
  device_seq?: number | null;
  prev_hmac_hex?: string | null;
  hmac_hex?: string | null;
}

export interface ExitReaderTapResponse {
  event_id: string;
  result: "GREEN" | "YELLOW" | "GRAY";
  message: string;
  mode: "ONLINE" | "PENDING" | "DUPLICATE";
  matched_on_id?: string | null;
  stop_seq?: number | null;
  stops_traveled?: number | null;
  refund_amount?: number;
}

export interface DeviceChallengeResponse {
  challenge_id: string;
  nonce: string;
  expires_in: number;
}

export interface CounterLoginRequest {
  username: string;
  password: string;
  public_key: string;
  challenge_id: string;
  signature: string;
  device_name?: string;
}

export interface ExitReaderAuthRequest {
  public_key: string;
  challenge_id: string;
  signature: string;
}
