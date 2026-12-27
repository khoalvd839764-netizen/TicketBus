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
  /** Chỉ có ở GET shifts/current (mở ca không trả). */
  counter_location?: string | null;
  breakdown?: CounterShiftBreakdown;
}

export interface CounterShiftBreakdown {
  cash_topup: number;
  card_deposit: number;
  /** Số âm: cọc và số dư đã trả khách. */
  refunds: number;
  handover_received: number;
  handover_count: number;
}

export interface CounterAssignment {
  start_at: string;
  end_at: string;
  counter_location: string | null;
}

export interface CounterIssueQuoteResponse {
  deposit_amount: number;
  initial_topup: number;
  total_due: number;
  min_topup: number;
  topup_options: number[];
}

export interface CounterLoginResponse {
  access_token?: string;
  refresh_token?: string;
  token_type?: "bearer";
  status?: "PREPARED" | "PENDING" | "ACTIVE";
  device_status: "PREPARED" | "PENDING" | "ACTIVE";
  enrollment_id?: string;
  pairing_code?: string;
  poll_after_seconds?: number;
  hmac_key?: string;
  message?: string;
  user?: {
    id: string;
    username: string;
    full_name: string | null;
    company_id: string;
  };
  device: {
    id?: string;
    name: string | null;
    kind: "COUNTER";
    status?: "ACTIVE" | "PENDING";
    company_name?: string;
    certificate?: string;
  };
}

export interface CounterCloseShiftResponse {
  id: string;
  slip_code: string;
  status: "CLOSED";
  opened_at: string;
  closed_at: string;
  receipt_note: string;
}

export interface CounterOtpRequestResponse {
  challenge_id: string;
  phone: string;
  expires_in: number;
  dev_otp?: string;
}

export interface CounterOtpVerifyResponse {
  verified: boolean;
  challenge_id: string;
  phone: string;
  purpose?: string;
}

export interface CounterCashTopupResponse {
  idempotent: boolean;
  transaction_id: string;
  amount: number;
  /** Chỉ biết số điện thoại: không có số dư, nợ. */
  limited_view?: boolean;
  debt_repaid?: number;
  balance?: number;
  debt_balance?: number;
  shift_id: string;
  shift_cash?: number;
}

export interface CounterIssueCardResponse {
  idempotent: boolean;
  card_id: string | null;
  card_uid: string;
  user_id?: string;
  deposit_amount: number;
  initial_topup?: number;
  total_collected?: number;
  balance?: number;
  shift_id: string;
  shift_cash?: number;
  guide_slip?: boolean;
}

export interface CounterReportLostResponse {
  card_id: string;
  status: "LOCKED";
  locked_at: string;
}

export interface CounterReissueCardResponse {
  idempotent: boolean;
  old_card_id: string;
  new_card_id?: string;
  new_card_uid: string;
  deposit_amount: number;
  balance?: number;
  shift_cash?: number;
  guide_slip?: boolean;
}

export interface CounterReplaceCardResponse {
  idempotent?: boolean;
  old_card_id: string;
  new_card_id: string;
  new_card_uid: string;
  deposit_amount: number;
  ledger_entries: number;
  guide_slip?: boolean;
}

export interface CounterCardReturnPreviewResponse {
  card_id: string;
  card_uid: string;
  deposit_amount: number;
  deposit_eligible: number;
  balance: number;
  debt_balance: number;
  card_damaged: boolean;
  shift_cash: number;
  refund_limit: number;
  insufficient_shift_cash: boolean;
  refundable_total: number;
  deposit_refunded: number;
  balance_refunded: number;
  total_paid_out: number;
  kept_in_wallet: number;
}

export interface CounterElderlyVerifyResponse {
  user_id: string;
  concession_type: "ELDERLY";
  age: number;
  birth_year: number;
  /** true: chỉ xem trước, chưa gắn ưu đãi. */
  preview: boolean;
}

export interface CounterComplaintResponse {
  id: string;
  status: "OPEN";
  channel: "COUNTER";
  reason: string;
  scan_count: number;
}

export interface ExitReaderAuthResponse {
  access_token: string;
  token_type: "bearer";
  device: {
    id: string;
    name: string | null;
    kind: "EXIT_READER";
    vehicle_plate: string;
    company_id: string;
    certificate: string;
  };
  hmac_key: string;
  /** null khi server chưa nhận sự kiện nào của máy. */
  event_chain: {
    last_seq: number;
    last_hmac_hex: string | null;
  } | null;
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
    exit_stop_seq: number | null;
    /** Khách thực trả tới lúc này (đã trừ hoàn chênh, hoàn khiếu nại). */
    fare_paid: number;
    /** Giá trừ lúc lên xe. */
    fare_charged: number;
    fare_rule_applied: string | null;
  }> | null;
}

export interface CounterTopupSuggestionsResponse {
  user_id: string;
  /** true: chỉ biết số điện thoại, không có số dư, nợ. */
  limited_view: boolean;
  balance?: number;
  debt_balance?: number;
  min_topup: number;
  min_boarding_balance: number;
  low_balance_warning?: boolean;
  suggested_amounts: number[];
  preview_debt_repaid?: number;
  preview_balance_after?: number;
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
  /** Chuyến đang chạy của xe, không có thì theo chuyến dự kiến trong ca; null khi không có cả hai. */
  direction: "OUT" | "BACK" | null;
  fare_mode: "FLAT" | "STOP_COUNT";
  exit_methods: string[];
  vehicle_plate: string;
  reader_enabled: boolean;
  /** Đã tắt đầu đọc: còn nhận quẹt tới mốc này cho khách lên trước lúc tắt; null là nghỉ ngay. */
  accept_until: string | null;
  start_at: string;
  end_at: string;
  running_trip_id: string | null;
  planned_trips: Array<{ direction: "OUT" | "BACK"; departure_at: string; arrival_at: string }>;
  stops: Array<{ direction: "OUT" | "BACK"; seq: number; name: string; lat: number; lng: number }>;
}

export interface ExitReaderScheduleResponse {
  /** Ngày làm việc (giờ Việt Nam) của lịch. */
  date: string;
  server_time: string;
  server_keys: Array<{ key_id: string; public_key: string; valid_to: string | null }>;
  items: ExitReaderScheduleItem[];
}

export interface ExitReaderTapRequest {
  event_id: string;
  method: "QR" | "NFC";
  card_uid?: string | null;
  qr_token?: string | null;
  /** null khi đầu đọc không xác định được trạm; chuỗi ký HMAC khi đó để rỗng ô này. */
  stop_seq: number | null;
  scanned_at?: string | null;
  lat?: number | null;
  lng?: number | null;
  /**
   * Chỉ /sync dùng device_seq, hmac và scanned_at; /tap bỏ qua và lấy giờ server.
   * hmac_hex = hex(HMAC-SHA256(khóa máy, (prev_hmac_hex ?? "") + chuỗi)), chuỗi =
   * `${event_id}|${device_seq}|${method}|${card_uid ?? ""}|${qr_token ?? ""}|${stop_seq}|${ms}|${latE6}|${lngE6}`.
   * event_id viết thường; ms = Date.parse(scanned_at); latE6 = Math.floor(lat * 1e6 + 0.5) (lng như vậy);
   * trường không gửi thì để rỗng. Nên luôn gửi scanned_at kèm múi giờ.
   */
  device_seq?: number | null;
  prev_hmac_hex?: string | null;
  hmac_hex?: string | null;
}

export interface ExitReaderTapResponse {
  event_id: string;
  result: "GREEN" | "YELLOW" | "GRAY";
  message: string;
  mode: "ONLINE" | "PENDING" | "DUPLICATE" | "REJECTED";
  matched_on_id?: string | null;
  stop_seq?: number | null;
  stop_name?: string | null;
  /** Lý do của kết quả GRAY. */
  reason?: "NO_BOARDING" | "READER_OFF" | "NO_STOP";
  stops_traveled?: number | null;
  refund_amount?: number;
}

/** Một phần tử của `results` từ /sync. Có trạng thái nào cũng là đã xử lý xong: app xóa khỏi hàng đợi. */
export type ExitReaderSyncResult = Omit<Partial<ExitReaderTapResponse>, "event_id"> & {
  /** null khi sự kiện hỏng tới mức không đọc được mã. */
  event_id: string | null;
  status: "ACCEPTED" | "DUPLICATE" | "REJECTED";
  reject_code: string | null;
};

export interface ExitReaderSyncResponse {
  processed: number;
  results: ExitReaderSyncResult[];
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

export interface CounterCollectionsReportRow {
  company_id: string;
  company_name: string;
  cash_topup: number;
  card_deposit: number;
  card_refund: number;
  net_collected: number;
}

export interface CounterCollectionsReport {
  from_date: string;
  to_date: string;
  items: CounterCollectionsReportRow[];
}
