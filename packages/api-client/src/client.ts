import type {
  Incident,
  IncidentHistoryQuery,
  RaiseIncidentRequest,
  UpdateIncidentRequest,
  AdminCardDetail,
  AdminDevice,
  AdminMe,
  AdminOtpRequired,
  AdminSession,
  AdminShift,
  AdminUser,
  ApproveDevicesRequest,
  ApproveDevicesResponse,
  BlockedItem,
  CenterAttention,
  ClientKind,
  CloseShiftRequest,
  ComplaintsReport,
  CreateAssignmentRequest,
  CreateTopupOrderRequest,
  CreateUserRequest,
  CurrentShift,
  Dashboard,
  DashboardAttention,
  DebtPage,
  DeviceChallenge,
  DeviceQuery,
  ForceCloseRequest,
  HealthResponse,
  OffboardCheck,
  OpenShiftRequest,
  OtpChallenge,
  Page,
  PageQuery,
  PassengerDevice,
  PassengerHome,
  PassengerProfile,
  PassengerTrip,
  PassengerTripDetail,
  PhoneChangeRequest,
  PosLoginRequest,
  PosLoginResult,
  PosShift,
  PosSyncToken,
  ProblemDetail,
  ReasonRequest,
  ReceiveCashRequest,
  ReferenceResponse,
  RegisterDeviceRequest,
  Report,
  ReportKind,
  ReportQuery,
  ResolveReviewFlagRequest,
  ResolveShiftRequest,
  ReviewFlag,
  ReviewFlagDetail,
  RouteDetail,
  RouteSummary,
  PublicStops,
  ServiceQualityReport,
  SettledShift,
  ShiftAssignment,
  ShiftCounts,
  ShiftQuery,
  ShiftSummary,
  SignedEvent,
  SyncResponse,
  TokenResponse,
  TopupOptions,
  TopupOrder,
  UpdateUserRequest,
  UnitAuditQuery,
  UserQuery,
  WalletTransaction,
  ExitSignalRequest,
  ExitSignalResponse,
  PosExitSignalsResponse,
  PlaceSearchRequest,
  PlaceSearchResponse,
  JourneySearchRequest,
  JourneySearchResponse,
  RouteShapeResponse,
  PickupCloseReason,
  PickupCreateRequest,
  PickupResponse,
  PosPickupsResponse,
  WalkRouteResponse,
  AdminAssignment,
  AdminCard,
  AdminCompany,
  AssignmentQuery,
  CardQuery,
  CounterCollectionsReport,
  DevicePage,
  DeviceProof,
  ReferenceQuery,
  ReportWrongCompanyRequest,
  ReviewFlagQuery,
  SearchQuery,
  ActiveTrip,
  ChildPass,
  ConcessionApplication,
  CreateChildPassRequest,
  CreateComplaintRequest,
  CreateConcessionApplicationRequest,
  AdminComplaintDetail,
  AdminComplaintSummary,
  AuditLogItem,
  ChangeRequestItem,
  OpsReferralItem,
  OpsReferralKind,
  PayeeAccount,
  PayeeAccountState,
  ChangeRequestMeta,
  CompanyContractItem,
  CompanyAttention,
  CompanyDetailBe10,
  CompanyRouteItem,
  CompanySummaryBe10,
  CreateChangeRequestPayload,
  CreateTimetablePayload,
  DispatchShiftItem,
  GenerateShiftsResult,
  OfflineSyncReport,
  PayAdjustmentItem,
  PayAdjustmentKind,
  PayBonusRuleItem,
  PayRateItem,
  PayrollPreview,
  PlannedTripItem,
  ShiftPlannedTripItem,
  ReplacementStaff,
  ResolveComplaintPayload,
  ScheduleAdherenceReport,
  StaffAbsenceItem,
  SupportTicketItem,
  SupportTicketAction,
  CreateFeedbackRequest,
  UnitAuditLog,
  DeviceStatusReport,
  BankDeposit,
  CreateBankDepositRequest,
  DepositableShift,
  FeedbackStatus,
  ServiceFeedback,
  StaffServiceFeedback,
  LoginHistoryItem,
  TimetableItem,
  UpdateChangeRequestPayload,
  VehicleItem,
  EkycVerifyRequest,
  EkycVerifyResult,
  ExitConfirmRequest,
  ExitConfirmResult,
  FarePreview,
  HoldAndNotifyRequest,
  NotifyDiscrepancyRequest,
  PassOption,
  PassengerCard,
  PassengerCardsResponse,
  PassengerComplaint,
  PassengerNotification,
  PassengerPass,
  PhoneOnlyExitReport,
  PurchasePassRequest,
  ReportLostCardRequest,
  RevealPhoneResponse,
  ReviewConcessionApplicationRequest,
  RouteCrowding,
  TripRatingRequest,
  VehiclePositionPayload,
  CounterCardReturnPreviewResponse,
  CounterAssignment,
  CounterCardReturnResponse,
  CounterIssueQuoteResponse,
  CounterCashTopupResponse,
  CounterCloseShiftResponse,
  CounterComplaintResponse,
  CounterCustomerLookupResponse,
  CounterElderlyVerifyResponse,
  CounterIssueCardResponse,
  CounterLoginRequest,
  CounterLoginResponse,
  CounterLookupReason,
  CounterOtpRequestResponse,
  CounterOtpVerifyResponse,
  CounterPendingHandoverItem,
  CounterReceiveCashResponse,
  CounterReissueCardResponse,
  CounterReplaceCardResponse,
  CounterReportLostResponse,
  CounterShiftInfo,
  CounterTopupSuggestionsResponse,
  ExitReaderAuthRequest,
  ExitReaderAuthResponse,
  ExitReaderScheduleResponse,
  ExitReaderSyncResponse,
  ExitReaderTapRequest,
  ExitReaderTapResponse,
  StaffAbsencePreview,
  StaffAppAbsenceItem,
  StaffMe,
  StaffScheduleItem,
  StaffTripsResponse,
  StaffPayrollResponse,
  StaffTicketItem,
} from "./types";
import type { DeleteTimetableResult, TimetableCsvImportResult, UpdateTimetablePayload } from "./types/qaSchedule"; // [A]
import type { DeviceLifecycleEvent } from "./types/qaDevice"; // [B]
import type {} from "./types/qaAttachment"; // [C]
import type {
  ChangePasswordClient,
  ChangePasswordRequest,
  ChangePasswordResponse,
  ResendActivationResponse,
  UpdatePassengerMeRequest,
} from "./types/qaAccount"; // [D]
import type {
  ChangeNoticeItem,
  FareGroupVersionsResponse,
  RouteVersionsResponse,
} from "./types/qaReport"; // [E]
import { createMockServer, type MockControl, type MockScenario, type MockServer } from "./mock/mockFetch";

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_SYNC_TIMEOUT_MS = 2000;

export interface AuthTokens {
  access_token: string;
  refresh_token: string;
}

export interface ApiClientConfig {
  baseUrl: string;
  mode: "mock" | "real";
  /** Client mặc định dùng để refresh token khi gặp HTTP 401. */
  client?: ClientKind;
  /** Hạn chờ chung mỗi lời gọi (ms), tính cả lúc đọc thân phản hồi. Mặc định 15000. */
  timeoutMs?: number;
  /** Phiên bản app, gửi ở header X-App-Version để server từ chối bản đã ngưng hỗ trợ. */
  appVersion?: string;
  /** Hạn chờ gửi sự kiện POS (ms). Mặc định 2000. Mốc 700 ms do app POS tự đo, không hủy yêu cầu. */
  syncTimeoutMs?: number;
  /** Bản giả lập dùng chung cho nhiều client; bỏ trống thì mỗi client một bản. */
  mockServer?: MockServer;
  /** Kịch bản ban đầu khi mode = "mock". */
  mockScenario?: MockScenario;
  /** Độ trễ giả lập khi mockScenario = "slow_server" (ms). */
  mockSlowDelayMs?: number;
  /** Cho phép truyền fetch tùy biến (test hoặc mock ngoài). */
  fetchImpl?: typeof fetch;
  /** Lấy token hiện tại. Đã truyền thì đây là nguồn duy nhất: trả null nghĩa là không có token. */
  getTokens?: () => AuthTokens | null;
  /** Gọi sau khi refresh token thành công. */
  onTokensUpdated?: (tokens: TokenResponse) => void;
  /** Gọi khi mất phiên (refresh bị 401). Lỗi mạng, hết hạn chờ, 5xx không gọi. */
  onSessionInvalid?: (err: ApiError) => void;
}

export class ApiError extends Error {
  public readonly problem: ProblemDetail;

  constructor(problem: ProblemDetail) {
    super(problem.detail || problem.title);
    this.name = "ApiError";
    this.problem = problem;
  }
}

function buildQuery(params?: object): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "name" in err && (err as { name: string }).name === "AbortError");
}

/** Đường dẫn công khai: 401 ở đây không phải do access token hết hạn. */
function isPublicAuthPath(path: string): boolean {
  return /\/auth\/(refresh|login|otp\/request|otp\/verify|password-reset\/\w+)$|\/pos\/devices\/(challenge|sync-token|enrollments\/[^/]+\/claim)$|\/counter\/devices\/challenge$|\/pos\/exit-reader\/(challenge|auth)$/.test(
    path,
  );
}

function clientError(code: "TIMEOUT_ERROR" | "NETWORK_ERROR", title: string, detail: string): ApiError {
  return new ApiError({ type: "about:blank", title, status: 0, detail, code });
}

interface CallOptions {
  timeoutMs?: number;
  parse?: "json" | "blob";
  refresh?: boolean;
  /** Dùng riêng token này: không lấy token phiên, không refresh, không báo mất phiên. */
  accessToken?: string;
}

export function createApiClient(config: ApiClientConfig) {
  const base = config.baseUrl.replace(/\/+$/, "");
  const mockServer =
    config.mode === "mock"
      ? (config.mockServer ??
        createMockServer({ scenario: config.mockScenario, slowDelayMs: config.mockSlowDelayMs }))
      : null;
  const fetchFn: typeof fetch = mockServer
    ? mockServer.fetch
    : (config.fetchImpl ?? ((input, init) => globalThis.fetch(input, init)));

  let inMemoryTokens: AuthTokens | null = null;
  let refreshInFlight: Promise<AuthTokens> | null = null;
  /** Tăng khi xóa phiên, để refresh đang chạy không ghi token trở lại. */
  let sessionEpoch = 0;

  function readTokens(): AuthTokens | null {
    return config.getTokens ? config.getTokens() : inMemoryTokens;
  }

  function saveTokens(res: TokenResponse) {
    inMemoryTokens = { access_token: res.access_token, refresh_token: res.refresh_token };
    config.onTokensUpdated?.(res);
  }

  function clearTokens() {
    sessionEpoch += 1;
    inMemoryTokens = null;
  }

  async function parseError(res: Response): Promise<ApiError> {
    let problem: ProblemDetail = {
      type: "about:blank",
      title: res.statusText || "Request failed",
      status: res.status,
      detail: `HTTP ${res.status}`,
      code: "HTTP_ERROR",
    };
    try {
      const body = await res.json();
      if (body && typeof body.code === "string") {
        problem = body as ProblemDetail;
      }
    } catch {
      // thân không phải JSON thì giữ lỗi mặc định
    }
    return new ApiError(problem);
  }

  /** Một lượt gọi HTTP; hạn chờ bao cả lúc đọc thân phản hồi. */
  async function send<T>(path: string, init: RequestInit | undefined, accessToken: string | null, opts: CallOptions): Promise<T> {
    const timeoutMs = opts.timeoutMs ?? config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const timeoutError = () =>
      clientError("TIMEOUT_ERROR", "Quá thời gian chờ", `Server không phản hồi trong ${timeoutMs} ms.`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(timeoutError());
        controller.abort();
      }, timeoutMs);
    });
    const exchange = async (): Promise<T> => {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(config.appVersion ? { "X-App-Version": config.appVersion } : {}),
        ...((init?.headers as Record<string, string> | undefined) ?? {}),
      };
      if (accessToken && !headers.Authorization) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const res = await fetchFn(`${base}${path}`, { ...init, headers, signal: controller.signal });
      if (!res.ok) throw await parseError(res);
      return (opts.parse === "blob" ? await res.blob() : await res.json()) as T;
    };
    try {
      return await Promise.race([exchange(), deadline]);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (isAbortError(err)) throw timeoutError();
      throw clientError("NETWORK_ERROR", "Mất kết nối mạng", err instanceof Error ? err.message : "Không kết nối được server.");
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshTokens(client: ClientKind, refreshToken: string): Promise<TokenResponse> {
    const epoch = sessionEpoch;
    try {
      const tokens = await send<TokenResponse>(
        `/api/v1/${client}/auth/refresh`,
        { method: "POST", body: JSON.stringify({ refresh_token: refreshToken }) },
        null,
        {},
      );
      if (epoch === sessionEpoch) saveTokens(tokens);
      return tokens;
    } catch (err) {
      // Chỉ 401 mới là mất phiên; lỗi khác giữ token để thử lại sau.
      if (err instanceof ApiError && err.problem.status === 401 && epoch === sessionEpoch) {
        clearTokens();
        config.onSessionInvalid?.(err);
      }
      throw err;
    }
  }

  function refreshOnce(client: ClientKind, refreshToken: string): Promise<AuthTokens> {
    refreshInFlight ??= refreshTokens(client, refreshToken).finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function request<T>(path: string, init?: RequestInit, opts: CallOptions = {}): Promise<T> {
    if (opts.accessToken) return send<T>(path, init, opts.accessToken, opts);
    const used = readTokens();
    try {
      return await send<T>(path, init, used?.access_token ?? null, opts);
    } catch (err) {
      const expired = err instanceof ApiError && err.problem.status === 401;
      if (!expired || opts.refresh === false || isPublicAuthPath(path)) throw err;
      let current = readTokens();
      if (!current) throw err;
      // Lời gọi khác đã làm mới xong thì chỉ thử lại, không refresh lần nữa.
      if (current.access_token === used?.access_token) {
        if (!config.client) throw err;
        current = await refreshOnce(config.client, current.refresh_token);
      }
      return send<T>(path, init, current.access_token, opts);
    }
  }

  function post<T>(path: string, body?: unknown, opts?: CallOptions): Promise<T> {
    return request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }, opts);
  }

  return {
    /** Bộ điều khiển bản giả lập; null ở chế độ real. */
    mock: (mockServer?.control ?? null) as MockControl | null,
    mode: config.mode,
    baseUrl: base,

    // ---------- Chung & xác thực ----------
    health(): Promise<HealthResponse> {
      return request<HealthResponse>("/api/v1/health", undefined, { refresh: false });
    },

    requestPassengerOtp(phone: string): Promise<OtpChallenge> {
      return request<OtpChallenge>("/api/v1/passenger/auth/otp/request", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
    },

    async verifyPassengerOtp(
      phone: string,
      challengeId: string,
      code: string,
      deviceLabel?: string,
    ): Promise<TokenResponse> {
      const res = await request<TokenResponse>("/api/v1/passenger/auth/otp/verify", {
        method: "POST",
        body: JSON.stringify({ phone, challenge_id: challengeId, code, device_label: deviceLabel }),
      });
      saveTokens(res);
      return res;
    },

    async staffLogin(
      client: Exclude<ClientKind, "passenger">,
      username: string,
      password: string,
      otpCode?: string,
      challengeId?: string,
      deviceLabel?: string,
      rememberBrowser?: boolean,
    ): Promise<TokenResponse | AdminOtpRequired> {
      const res = await request<TokenResponse | AdminOtpRequired>(`/api/v1/${client}/auth/login`, {
        method: "POST",
        body: JSON.stringify({
          username,
          password,
          otp_code: otpCode,
          challenge_id: challengeId,
          device_label: deviceLabel,
          ...(client === "admin" && rememberBrowser !== undefined ? { remember_browser: rememberBrowser } : {}),
        }),
      });
      if (!("otp_required" in res)) {
        saveTokens(res);
      }
      return res;
    },

    getTrustedBrowsersCount(): Promise<{ count: number }> {
      return request<{ count: number }>("/api/v1/admin/auth/trusted-browsers");
    },

    forgetTrustedBrowsers(): Promise<{ status: string; revoked_count: number }> {
      return request<{ status: string; revoked_count: number }>("/api/v1/admin/auth/trusted-browsers", {
        method: "DELETE",
      });
    },

    refreshToken(client: ClientKind, refreshToken: string): Promise<TokenResponse> {
      return refreshTokens(client, refreshToken);
    },

    /** Xóa token khi đăng xuất xong hoặc server trả 401; lỗi mạng thì giữ để thử lại. */
    async logout(client: ClientKind): Promise<{ status: string }> {
      try {
        const res = await post<{ status: string }>(`/api/v1/${client}/auth/logout`);
        clearTokens();
        return res;
      } catch (err) {
        if (err instanceof ApiError && err.problem.status === 401) clearTokens();
        throw err;
      }
    },

    requestPasswordReset(phone: string): Promise<OtpChallenge> {
      return request<OtpChallenge>("/api/v1/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
    },

    confirmPasswordReset(
      phone: string,
      challengeId: string,
      code: string,
      newPassword: string,
    ): Promise<{ status: string; revoked_sessions: number }> {
      return request("/api/v1/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ phone, challenge_id: challengeId, code, new_password: newPassword }),
      });
    },

    // ---------- App Hành khách (FE02) ----------
    listPublicRoutes(): Promise<Page<RouteSummary>> {
      return request<Page<RouteSummary>>("/api/v1/passenger/public/routes");
    },

    listPublicStops(): Promise<PublicStops> {
      return request<PublicStops>("/api/v1/passenger/public/stops");
    },

    getPublicRoute(routeId: string): Promise<RouteDetail> {
      return request<RouteDetail>(`/api/v1/passenger/public/routes/${routeId}`);
    },

    getPassengerMe(): Promise<PassengerProfile> {
      return request<PassengerProfile>("/api/v1/passenger/me");
    },

    getPassengerHome(): Promise<PassengerHome> {
      return request<PassengerHome>("/api/v1/passenger/home");
    },

    createPassengerDeviceChallenge(publicKey: string): Promise<DeviceChallenge> {
      return post<DeviceChallenge>("/api/v1/passenger/devices/challenge", { public_key: publicKey });
    },

    requestPassengerDeviceChangeOtp(): Promise<OtpChallenge> {
      return post<OtpChallenge>("/api/v1/passenger/devices/change-otp");
    },

    registerPassengerDevice(body: RegisterDeviceRequest): Promise<PassengerDevice> {
      return request<PassengerDevice>("/api/v1/passenger/devices", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    getTopupOptions(): Promise<TopupOptions> {
      return request<TopupOptions>("/api/v1/passenger/topup/options");
    },

    /** `idempotencyKey`: sinh một lần cho một ý định nạp, gửi lại giữ nguyên. */
    createTopupOrder(body: CreateTopupOrderRequest, idempotencyKey: string): Promise<TopupOrder> {
      return request<TopupOrder>("/api/v1/passenger/topup/orders", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    getTopupOrder(orderId: string): Promise<TopupOrder> {
      return request<TopupOrder>(`/api/v1/passenger/topup/orders/${orderId}`);
    },

    /** Chỉ bản dev và demo: khách tự báo đã chuyển khoản VietQR. */
    confirmTopupOrder(orderId: string): Promise<TopupOrder> {
      return post<TopupOrder>(`/api/v1/passenger/topup/orders/${orderId}/confirm`, {});
    },

    listWalletTransactions(query?: PageQuery): Promise<Page<WalletTransaction>> {
      return request<Page<WalletTransaction>>(`/api/v1/passenger/wallet/transactions${buildQuery(query)}`);
    },

    listPassengerTrips(query?: PageQuery): Promise<Page<PassengerTrip>> {
      return request<Page<PassengerTrip>>(`/api/v1/passenger/trips${buildQuery(query)}`);
    },

    getPassengerTrip(scanId: string): Promise<PassengerTripDetail> {
      return request<PassengerTripDetail>(`/api/v1/passenger/trips/${scanId}`);
    },

    // ---------- App Soát vé POS (FE03, FE04) ----------
    createPosDeviceChallenge(publicKey: string): Promise<DeviceChallenge> {
      return post<DeviceChallenge>("/api/v1/pos/devices/challenge", { public_key: publicKey });
    },

    async posLogin(body: PosLoginRequest): Promise<PosLoginResult> {
      const res = await post<PosLoginResult>("/api/v1/pos/auth/login", body);
      if ("access_token" in res) saveTokens(res);
      return res;
    },

    /** Máy chờ duyệt hỏi lại sau mỗi `poll_after_seconds`; ACTIVE thì token được lưu. */
    async claimPosEnrollment(enrollmentId: string, proof: DeviceProof): Promise<PosLoginResult> {
      const res = await post<PosLoginResult>(`/api/v1/pos/devices/enrollments/${enrollmentId}/claim`, proof);
      if ("access_token" in res) saveTokens(res);
      return res;
    },

    listPosShiftAssignments(): Promise<{ items: ShiftAssignment[] }> {
      return request<{ items: ShiftAssignment[] }>("/api/v1/pos/shifts/assignments");
    },

    openPosShift(body: OpenShiftRequest): Promise<PosShift> {
      return request<PosShift>("/api/v1/pos/shifts/open", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    getCurrentPosShift(): Promise<CurrentShift> {
      return request<CurrentShift>("/api/v1/pos/shifts/current");
    },

    getPosReference(query: ReferenceQuery = {}): Promise<ReferenceResponse> {
      const known = Object.entries(query.known ?? {})
        .map(([kind, version]) => `${kind}:${version}`)
        .join(",");
      return request<ReferenceResponse>(
        `/api/v1/pos/reference${buildQuery({ assignment_id: query.assignment_id, known })}`,
      );
    },

    /** Máy đã bị thu hồi xin token gửi nốt hàng đợi; máy khác bị 403 DEVICE_PROOF_INVALID. */
    createPosSyncToken(proof: DeviceProof): Promise<PosSyncToken> {
      return post<PosSyncToken>("/api/v1/pos/devices/sync-token", proof);
    },

    syncPosEvents(events: SignedEvent[], opts?: { timeoutMs?: number; accessToken?: string }): Promise<SyncResponse> {
      return post<SyncResponse>(
        "/api/v1/pos/events/sync",
        { events },
        { timeoutMs: opts?.timeoutMs ?? config.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS, accessToken: opts?.accessToken },
      );
    },

    closePosShift(shiftId: string, body: CloseShiftRequest): Promise<ShiftSummary> {
      return request<ShiftSummary>(`/api/v1/pos/shifts/${shiftId}/close`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    // ---------- Web Admin (FE06, FE07) ----------
    getAdminMe(): Promise<AdminMe> {
      return request<AdminMe>("/api/v1/admin/me");
    },

    listAdminUsers(query?: UserQuery): Promise<Page<AdminUser>> {
      return request<Page<AdminUser>>(`/api/v1/admin/users${buildQuery(query)}`);
    },

    getAdminUser(userId: string): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}`);
    },

    createAdminUser(body: CreateUserRequest): Promise<AdminUser> {
      return request<AdminUser>("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    updateAdminUser(userId: string, body: UpdateUserRequest): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },

    confirmAdminUser(userId: string): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}/confirm`, { method: "POST" });
    },

    rejectAdminUser(userId: string, body: ReasonRequest): Promise<AdminUser> {
      return post<AdminUser>(`/api/v1/admin/users/${userId}/reject`, body);
    },

    requestSelfAdminPhoneChangeOtp(body: { new_phone: string }): Promise<OtpChallenge> {
      return post<OtpChallenge>("/api/v1/admin/me/phone-change/otp", body);
    },

    confirmSelfAdminPhoneChange(body: {
      new_phone: string;
      challenge_id: string;
      code: string;
      reason?: string;
    }): Promise<AdminUser> {
      return post<AdminUser>("/api/v1/admin/me/phone-change", body);
    },

    lockAdminUser(userId: string, body: ReasonRequest): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}/lock`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    unlockAdminUser(userId: string, body: ReasonRequest): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}/unlock`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    requestAdminPhoneChange(userId: string, body: PhoneChangeRequest): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}/phone-change`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    confirmAdminPhoneChange(userId: string): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}/confirm-phone-change`, { method: "POST" });
    },

    rejectAdminPhoneChange(userId: string, body: ReasonRequest): Promise<AdminUser> {
      return post<AdminUser>(`/api/v1/admin/users/${userId}/reject-phone-change`, body);
    },

    sendAdminPasswordResetLink(userId: string): Promise<{ status: string }> {
      return post<{ status: string }>(`/api/v1/admin/users/${userId}/password-reset-link`);
    },

    listAdminCompanies(): Promise<{ items: AdminCompany[] }> {
      return request<{ items: AdminCompany[] }>("/api/v1/admin/companies");
    },

    /** AG10: báo sai đơn vị rồi đăng xuất. */
    async reportWrongCompany(body: ReportWrongCompanyRequest): Promise<{ status: string }> {
      const res = await post<{ status: string }>("/api/v1/admin/auth/report-wrong-company", body);
      clearTokens();
      return res;
    },

    getAdminOffboardCheck(userId: string): Promise<OffboardCheck> {
      return request<OffboardCheck>(`/api/v1/admin/users/${userId}/offboard-check`);
    },

    offboardAdminUser(userId: string, body: ReasonRequest): Promise<AdminUser> {
      return request<AdminUser>(`/api/v1/admin/users/${userId}/offboard`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listAdminSessions(query?: PageQuery): Promise<Page<AdminSession>> {
      return request<Page<AdminSession>>(`/api/v1/admin/sessions${buildQuery(query)}`);
    },

    revokeAdminSession(sessionId: string, body: ReasonRequest): Promise<{ status: string; session_id: string }> {
      return request(`/api/v1/admin/sessions/${sessionId}/revoke`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listAdminDevices(query?: DeviceQuery): Promise<DevicePage> {
      return request<DevicePage>(`/api/v1/admin/devices${buildQuery(query)}`);
    },

    approveAdminDevices(body: ApproveDevicesRequest): Promise<ApproveDevicesResponse> {
      return request<ApproveDevicesResponse>("/api/v1/admin/devices/approve", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    rejectAdminDevice(deviceId: string, body: ReasonRequest): Promise<AdminDevice> {
      return request<AdminDevice>(`/api/v1/admin/devices/${deviceId}/reject`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    revokeAdminDevice(deviceId: string, body: ReasonRequest): Promise<AdminDevice> {
      return request<AdminDevice>(`/api/v1/admin/devices/${deviceId}/revoke`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listAdminAssignments(query?: AssignmentQuery): Promise<Page<AdminAssignment>> {
      return request<Page<AdminAssignment>>(`/api/v1/admin/assignments${buildQuery(query)}`);
    },

    createAdminAssignment(body: CreateAssignmentRequest): Promise<AdminAssignment> {
      return request<AdminAssignment>("/api/v1/admin/assignments", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    cancelAdminAssignment(assignmentId: string): Promise<AdminAssignment> {
      return post<AdminAssignment>(`/api/v1/admin/assignments/${assignmentId}/cancel`);
    },

    getAdminShiftCounts(query?: { date?: string }): Promise<ShiftCounts> {
      return request<ShiftCounts>(`/api/v1/admin/shifts/counts${buildQuery(query)}`);
    },

    listAdminShifts(query: ShiftQuery): Promise<Page<AdminShift>> {
      return request<Page<AdminShift>>(`/api/v1/admin/shifts${buildQuery(query)}`);
    },

    receiveAdminShiftCash(shiftId: string, body: ReceiveCashRequest): Promise<SettledShift> {
      return request<SettledShift>(`/api/v1/admin/shifts/${shiftId}/receive-cash`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    resolveAdminShift(shiftId: string, body: ResolveShiftRequest): Promise<SettledShift> {
      return request<SettledShift>(`/api/v1/admin/shifts/${shiftId}/resolve`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    forceCloseAdminShift(shiftId: string, body: ForceCloseRequest): Promise<AdminShift> {
      return request<AdminShift>(`/api/v1/admin/shifts/${shiftId}/force-close`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listBlockedItems(query?: SearchQuery): Promise<Page<BlockedItem>> {
      return request<Page<BlockedItem>>(`/api/v1/admin/blocked-items${buildQuery(query)}`);
    },

    unblockAdminUser(
      userId: string,
      reason: string,
    ): Promise<{ user_id: string; unblocked: boolean; removed_count: number }> {
      return post<{ user_id: string; unblocked: boolean; removed_count: number }>(
        `/api/v1/admin/blocked/users/${userId}/unblock`,
        { reason },
      );
    },

    listDebtAccounts(query?: SearchQuery): Promise<DebtPage> {
      return request<DebtPage>(`/api/v1/admin/debt-accounts${buildQuery(query)}`);
    },

    listAdminCards(query?: CardQuery): Promise<Page<AdminCard>> {
      return request<Page<AdminCard>>(`/api/v1/admin/cards${buildQuery(query)}`);
    },

    getAdminCard(cardId: string): Promise<AdminCardDetail> {
      return request<AdminCardDetail>(`/api/v1/admin/cards/${cardId}`);
    },

    lockAdminCard(cardId: string, body: ReasonRequest): Promise<{ id: string; status: string }> {
      return request(`/api/v1/admin/cards/${cardId}/lock`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    unlockAdminCard(cardId: string, body: ReasonRequest): Promise<{ id: string; status: string }> {
      return request(`/api/v1/admin/cards/${cardId}/unlock`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listReviewFlags(query?: ReviewFlagQuery): Promise<Page<ReviewFlag>> {
      return request<Page<ReviewFlag>>(`/api/v1/admin/review-flags${buildQuery(query)}`);
    },

    getReviewFlag(flagId: string): Promise<ReviewFlagDetail> {
      return request<ReviewFlagDetail>(`/api/v1/admin/review-flags/${flagId}`);
    },

    resolveReviewFlag(flagId: string, body: ResolveReviewFlagRequest): Promise<ReviewFlag> {
      return request<ReviewFlag>(`/api/v1/admin/review-flags/${flagId}/resolve`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    markReviewFlagCompanySeen(flagId: string): Promise<{ ok: boolean; flag_id: string }> {
      return post<{ ok: boolean; flag_id: string }>(`/api/v1/admin/review-flags/${flagId}/company-seen`);
    },

    reopenAdminSupportTicket(ticketId: string, reason?: string): Promise<SupportTicketItem> {
      return post<SupportTicketItem>(`/api/v1/admin/support-tickets/${ticketId}/reopen`, { reason: reason ?? null });
    },

    getDashboard(): Promise<Dashboard> {
      return request<Dashboard>("/api/v1/admin/dashboard");
    },

    getDashboardAttention(): Promise<DashboardAttention> {
      return request<DashboardAttention>("/api/v1/admin/dashboard/attention");
    },

    getCompanyAttention(): Promise<CompanyAttention> {
      return request<CompanyAttention>("/api/v1/admin/dashboard/company-attention");
    },

    getCenterAttention(): Promise<CenterAttention> {
      return request<CenterAttention>("/api/v1/admin/dashboard/center-attention");
    },

    /** File Excel của báo cáo đang xem. */
    downloadReport(kind: ReportKind, query: ReportQuery): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/reports/${kind}/export${buildQuery(query)}`, undefined, { parse: "blob" });
    },

    getReport<K extends ReportKind>(kind: K, query: ReportQuery): Promise<Report<K>> {
      return request<Report<K>>(`/api/v1/admin/reports/${kind}${buildQuery(query)}`);
    },

    // --- N2 & BE05 bổ sung ---
    listPassengerCards(): Promise<PassengerCardsResponse> {
      return request<PassengerCardsResponse>("/api/v1/passenger/cards");
    },

    requestReportLostCardOtp(cardId: string): Promise<OtpChallenge> {
      return post<OtpChallenge>(`/api/v1/passenger/cards/${cardId}/report-lost/otp`);
    },

    reportLostCard(cardId: string, body: ReportLostCardRequest): Promise<PassengerCard> {
      return request<PassengerCard>(`/api/v1/passenger/cards/${cardId}/report-lost`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    revealAdminUserPhone(userId: string, reason: string): Promise<RevealPhoneResponse> {
      return request<RevealPhoneResponse>(`/api/v1/admin/users/${userId}/reveal-phone`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      });
    },

    holdAndNotifyReviewFlag(flagId: string, body: HoldAndNotifyRequest): Promise<{ ok: boolean; status: string }> {
      return request(`/api/v1/admin/review-flags/${flagId}/hold-and-notify`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    notifyAdminShiftDiscrepancy(shiftId: string, body: NotifyDiscrepancyRequest): Promise<{ ok: boolean; notified_count: number }> {
      return request(`/api/v1/admin/shifts/${shiftId}/notify-discrepancy`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    // --- BE07: Giá đầy đủ, vé kỳ, xác nhận xuống, vị trí xe ---
    getFarePreview(query: { route_id: string; direction?: "OUT" | "BACK"; from_seq?: number; to_seq?: number }): Promise<FarePreview> {
      return request<FarePreview>(`/api/v1/passenger/public/fare-preview${buildQuery(query)}`);
    },

    getRouteCrowding(routeId: string): Promise<RouteCrowding> {
      return request<RouteCrowding>(`/api/v1/passenger/public/routes/${routeId}/crowding`);
    },

    getPassOptions(): Promise<{ items: PassOption[] }> {
      return request<{ items: PassOption[] }>("/api/v1/passenger/passes/options");
    },

    listPassengerPasses(): Promise<Page<PassengerPass>> {
      return request<Page<PassengerPass>>("/api/v1/passenger/passes");
    },

    purchasePass(body: PurchasePassRequest, idempotencyKey: string): Promise<PassengerPass> {
      return request<PassengerPass>("/api/v1/passenger/passes", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    cancelPass(passId: string): Promise<PassengerPass> {
      return post<PassengerPass>(`/api/v1/passenger/passes/${passId}/cancel`);
    },

    getActiveTrip(): Promise<{ active_trip: ActiveTrip | null }> {
      return request<{ active_trip: ActiveTrip | null }>("/api/v1/passenger/active-trip");
    },

    confirmExit(body: ExitConfirmRequest): Promise<ExitConfirmResult> {
      return request<ExitConfirmResult>("/api/v1/passenger/exit-confirm", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    rateTrip(scanId: string, body: TripRatingRequest): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>(`/api/v1/passenger/trips/${scanId}/rating`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    sendVehiclePosition(body: VehiclePositionPayload): Promise<{ ok: boolean }> {
      return request<{ ok: boolean }>("/api/v1/pos/vehicle-positions", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    getPhoneOnlyExitReport(query: { from_date: string; to_date: string }): Promise<PhoneOnlyExitReport> {
      return request<PhoneOnlyExitReport>(`/api/v1/admin/reports/phone-only-exits${buildQuery(query)}`);
    },

    // --- BE13: eKYC giả lập, HSSV, trẻ em, thông báo, khiếu nại ---
    verifyEkyc(body: EkycVerifyRequest): Promise<EkycVerifyResult> {
      return request<EkycVerifyResult>("/api/v1/passenger/ekyc/verify", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listAdminEkycProfiles(query?: { status?: string }): Promise<{
      /** Tổng số hồ sơ khớp bộ lọc; items chỉ gồm 100 hồ sơ đầu. */
      total?: number;
      items: Array<{
        user_id: string;
        full_name: string | null;
        phone_masked: string;
        birth_year: number | null;
        birth_date: string | null;
        hometown: string | null;
        ekyc_verified: boolean;
        ekyc_status: "NONE" | "AUTO_APPROVED" | "PENDING_REVIEW" | "APPROVED" | "REVOKED";
        ekyc_revoked_reason: string | null;
        has_front_image: boolean;
        has_back_image: boolean;
        concession: string;
        /** Từng bị thu hồi, khách đã gửi lại và đang chờ duyệt. */
        resubmitted: boolean;
        submitted_at: string | null;
        reviewed_at: string | null;
      }>;
    }> {
      return request(`/api/v1/admin/ekyc-profiles${buildQuery(query)}`);
    },

    approveAdminEkyc(userId: string, submittedAt?: string | null): Promise<{ user_id: string; ekyc_status: string; concession: string }> {
      return post(`/api/v1/admin/ekyc-profiles/${userId}/approve`, { submitted_at: submittedAt ?? null });
    },

    revokeAdminEkyc(userId: string, reason: string): Promise<{ user_id: string; ekyc_status: string; concession: string }> {
      return post(`/api/v1/admin/ekyc-profiles/${userId}/revoke`, { reason });
    },

    /** Ảnh CCCD của hồ sơ định danh. */
    getAdminEkycImage(userId: string, side: "front" | "back"): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/ekyc-profiles/${userId}/images/${side}`, undefined, { parse: "blob" });
    },

    listConcessionApplications(): Promise<Page<ConcessionApplication>> {
      return request<Page<ConcessionApplication>>("/api/v1/passenger/concession-applications");
    },

    submitConcessionApplication(body: CreateConcessionApplicationRequest): Promise<ConcessionApplication> {
      return request<ConcessionApplication>("/api/v1/passenger/concession-applications", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    listAdminConcessionApplications(query?: { status?: string; cursor?: string; limit?: number }): Promise<Page<ConcessionApplication>> {
      return request<Page<ConcessionApplication>>(`/api/v1/admin/concession-applications${buildQuery(query)}`);
    },

    getAdminConcessionApplication(id: string): Promise<ConcessionApplication> {
      return request<ConcessionApplication>(`/api/v1/admin/concession-applications/${id}`);
    },

    reviewAdminConcessionApplication(id: string, body: ReviewConcessionApplicationRequest): Promise<ConcessionApplication> {
      return request<ConcessionApplication>(`/api/v1/admin/concession-applications/${id}/review`, {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    getAdminConcessionDocument(id: string): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/concession-applications/${id}/document`, undefined, { parse: "blob" });
    },

    getAdminConcessionCccdDocument(id: string): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/concession-applications/${id}/cccd-document`, undefined, { parse: "blob" });
    },

    listChildPasses(): Promise<Page<ChildPass>> {
      return request<Page<ChildPass>>("/api/v1/passenger/child-passes");
    },

    createChildPass(body: CreateChildPassRequest): Promise<ChildPass> {
      return request<ChildPass>("/api/v1/passenger/child-passes", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    lockChildPass(id: string): Promise<ChildPass> {
      return post<ChildPass>(`/api/v1/passenger/child-passes/${id}/lock`);
    },

    rotateChildPass(id: string): Promise<ChildPass> {
      return post<ChildPass>(`/api/v1/passenger/child-passes/${id}/rotate`);
    },

    listPassengerFeedback(): Promise<Page<ServiceFeedback>> {
      return request<Page<ServiceFeedback>>("/api/v1/passenger/feedback");
    },

    createPassengerFeedback(body: CreateFeedbackRequest): Promise<ServiceFeedback> {
      return post<ServiceFeedback>("/api/v1/passenger/feedback", body);
    },

    listAdminFeedback(query?: { status?: FeedbackStatus; cursor?: string; limit?: number }): Promise<Page<StaffServiceFeedback>> {
      return request<Page<StaffServiceFeedback>>(`/api/v1/admin/feedback${buildQuery({ ...query })}`);
    },

    replyAdminFeedback(id: string, reply: string): Promise<StaffServiceFeedback> {
      return post<StaffServiceFeedback>(`/api/v1/admin/feedback/${id}/reply`, { reply });
    },

    listBankDeposits(query?: PageQuery): Promise<Page<BankDeposit>> {
      return request<Page<BankDeposit>>(`/api/v1/admin/bank-deposits${buildQuery(query)}`);
    },

    listDepositableShifts(): Promise<{ items: DepositableShift[] }> {
      return request<{ items: DepositableShift[] }>("/api/v1/admin/bank-deposits/eligible-shifts");
    },

    recordBankDeposit(body: CreateBankDepositRequest): Promise<BankDeposit> {
      return post<BankDeposit>("/api/v1/admin/bank-deposits", body);
    },

    voidBankDeposit(id: string, reason: string): Promise<BankDeposit> {
      return post<BankDeposit>(`/api/v1/admin/bank-deposits/${id}/void`, { reason });
    },

    getBankDepositProof(id: string): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/bank-deposits/${id}/proof`, undefined, { parse: "blob" });
    },

    listPassengerNotifications(): Promise<Page<PassengerNotification>> {
      return request<Page<PassengerNotification>>("/api/v1/passenger/notifications");
    },

    markNotificationRead(id: string): Promise<PassengerNotification> {
      return post<PassengerNotification>(`/api/v1/passenger/notifications/${id}/read`);
    },

    listStaffNotifications(): Promise<Page<PassengerNotification>> {
      return request<Page<PassengerNotification>>("/api/v1/staff/notifications");
    },

    markStaffNotificationRead(id: string): Promise<PassengerNotification> {
      return post<PassengerNotification>(`/api/v1/staff/notifications/${id}/read`);
    },

    listPassengerComplaints(): Promise<Page<PassengerComplaint>> {
      return request<Page<PassengerComplaint>>("/api/v1/passenger/complaints");
    },

    createPassengerComplaint(body: CreateComplaintRequest): Promise<PassengerComplaint> {
      return request<PassengerComplaint>("/api/v1/passenger/complaints", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    // --- BE08: Duyệt thay đổi, nhật ký, khiếu nại, tắt khẩn cấp ---
    getChangeRequestMeta(): Promise<ChangeRequestMeta> {
      return request<ChangeRequestMeta>("/api/v1/admin/change-requests/meta");
    },

    listChangeRequests(query?: { status?: string; kind?: string; cursor?: string; limit?: number }): Promise<Page<ChangeRequestItem>> {
      return request<Page<ChangeRequestItem>>(`/api/v1/admin/change-requests${buildQuery(query)}`);
    },

    getPayeeAccount(): Promise<PayeeAccountState> {
      return request<PayeeAccountState>("/api/v1/admin/payee-account");
    },

    previewPayeeQr(body: PayeeAccount): Promise<{ qr_payload: string }> {
      return post<{ qr_payload: string }>("/api/v1/admin/payee-account/preview", body);
    },

    getChangeRequest(id: string): Promise<ChangeRequestItem> {
      return request<ChangeRequestItem>(`/api/v1/admin/change-requests/${id}`);
    },

    createChangeRequest(body: CreateChangeRequestPayload): Promise<ChangeRequestItem> {
      return request<ChangeRequestItem>("/api/v1/admin/change-requests", {
        method: "POST",
        body: JSON.stringify(body),
      });
    },

    updateChangeRequest(id: string, body: UpdateChangeRequestPayload): Promise<ChangeRequestItem> {
      return request<ChangeRequestItem>(`/api/v1/admin/change-requests/${id}`, {
        method: "PUT",
        body: JSON.stringify(body),
      });
    },

    submitChangeRequest(id: string): Promise<ChangeRequestItem> {
      return post<ChangeRequestItem>(`/api/v1/admin/change-requests/${id}/submit`);
    },

    cancelChangeRequest(id: string): Promise<ChangeRequestItem> {
      return post<ChangeRequestItem>(`/api/v1/admin/change-requests/${id}/cancel`);
    },

    approveChangeRequest(id: string): Promise<ChangeRequestItem> {
      return post<ChangeRequestItem>(`/api/v1/admin/change-requests/${id}/approve`);
    },

    rejectChangeRequest(id: string, rejectReason: string): Promise<ChangeRequestItem> {
      return post<ChangeRequestItem>(`/api/v1/admin/change-requests/${id}/reject`, { reject_reason: rejectReason });
    },

    suspendRouteExitMethods(routeId: string, suspended: Array<"APP" | "READER">, reason: string): Promise<{ route_id: string; ref: string; name: string; exit_methods_suspended: string | null }> {
      return request(`/api/v1/admin/routes/${routeId}/exit-suspend`, {
        method: "PUT",
        body: JSON.stringify({ suspended, reason }),
      });
    },

    listAuditLogs(query?: { entity?: string; actor_id?: string; from?: string; to?: string; cursor?: string; limit?: number }): Promise<Page<AuditLogItem>> {
      return request<Page<AuditLogItem>>(`/api/v1/admin/audit-logs${buildQuery(query)}`);
    },

    listAdminComplaints(query?: { status?: string; cursor?: string; limit?: number }): Promise<Page<AdminComplaintSummary>> {
      return request<Page<AdminComplaintSummary>>(`/api/v1/admin/complaints${buildQuery(query)}`);
    },

    getAdminComplaint(id: string): Promise<AdminComplaintDetail> {
      return request<AdminComplaintDetail>(`/api/v1/admin/complaints/${id}`);
    },

    resolveAdminComplaint(id: string, body: ResolveComplaintPayload): Promise<AdminComplaintDetail> {
      return post<AdminComplaintDetail>(`/api/v1/admin/complaints/${id}/resolve`, body);
    },

    createOpsReferral(
      complaintId: string,
      body: { route_id: string; kind: OpsReferralKind; note: string },
    ): Promise<OpsReferralItem> {
      return post<OpsReferralItem>(`/api/v1/admin/complaints/${complaintId}/referrals`, body);
    },

    listOpsReferrals(query?: { status?: "OPEN" | "ANSWERED"; cursor?: string; limit?: number }): Promise<Page<OpsReferralItem>> {
      return request<Page<OpsReferralItem>>(`/api/v1/admin/ops-referrals${buildQuery(query)}`);
    },

    answerOpsReferral(referralId: string, answer: string): Promise<OpsReferralItem> {
      return post<OpsReferralItem>(`/api/v1/admin/ops-referrals/${referralId}/answer`, { answer });
    },

    // --- Đợt 8: BE09 & BE10 ---
    listTimetables(query?: { route_id?: string; day_type?: string; direction?: string; on_date?: string }): Promise<{ items: TimetableItem[] }> {
      return request<{ items: TimetableItem[] }>(`/api/v1/admin/timetables${buildQuery(query)}`);
    },

    createTimetable(body: CreateTimetablePayload): Promise<TimetableItem> {
      return post<TimetableItem>("/api/v1/admin/timetables", body);
    },

    listTimetableTrips(id: string): Promise<{ timetable_id: string; items: PlannedTripItem[] }> {
      return request<{ timetable_id: string; items: PlannedTripItem[] }>(`/api/v1/admin/timetables/${id}/trips`);
    },

    generateShifts(body: { route_id: string; work_date: string; num_vehicles: number; vehicle_plates?: string[]; duty?: "DRIVER" | "ATTENDANT" }): Promise<GenerateShiftsResult> {
      return post<GenerateShiftsResult>("/api/v1/admin/assignments/generate-shifts", body);
    },

    listShiftTrips(assignmentId: string): Promise<{ shift_assignment_id: string; items: ShiftPlannedTripItem[] }> {
      return request<{ shift_assignment_id: string; items: ShiftPlannedTripItem[] }>(`/api/v1/admin/assignments/${assignmentId}/trips`);
    },

    moveShiftTrips(targetAssignmentId: string, plannedTripIds: string[]): Promise<{ shift_assignment_id: string; planned_trip_count: number }> {
      return post<{ shift_assignment_id: string; planned_trip_count: number }>(`/api/v1/admin/assignments/${targetAssignmentId}/trips`, {
        planned_trip_ids: plannedTripIds,
      });
    },

    assignShift(id: string, body: { user_id: string; vehicle_plate?: string; start_at?: string; end_at?: string; override_reason?: string }): Promise<Record<string, unknown>> {
      return request(`/api/v1/admin/assignments/${id}/assign`, { method: "PUT", body: JSON.stringify(body) });
    },

    listCompanyRoutes(query?: { date?: string; company_id?: string }): Promise<{ date: string; items: CompanyRouteItem[] }> {
      return request<{ date: string; items: CompanyRouteItem[] }>(`/api/v1/admin/company/routes${buildQuery(query)}`);
    },

    getDispatchToday(query?: { date?: string; company_id?: string }): Promise<{ date: string; items: DispatchShiftItem[] }> {
      return request<{ date: string; items: DispatchShiftItem[] }>(`/api/v1/admin/dispatch/today${buildQuery(query)}`);
    },

    markShiftAbsent(id: string, reason?: string): Promise<{ id: string; status: string; replacements: ReplacementStaff[] }> {
      return post(`/api/v1/admin/dispatch/${id}/mark-absent`, { reason });
    },

    unmarkShiftAbsent(id: string, reason?: string): Promise<{ id: string; status: string }> {
      return post(`/api/v1/admin/dispatch/${id}/unmark-absent`, { reason });
    },

    listShiftReplacements(id: string): Promise<{ assignment_id: string; items: ReplacementStaff[] }> {
      return request(`/api/v1/admin/dispatch/${id}/replacements`);
    },

    replaceShiftStaff(id: string, body: { user_id: string; override_reason?: string }): Promise<Record<string, unknown>> {
      return post(`/api/v1/admin/dispatch/${id}/replace`, body);
    },

    swapShiftVehicle(
      id: string,
      body: { vehicle_plate: string; reason?: string },
    ): Promise<{ assignment_id: string; old_vehicle_plate: string | null; vehicle_plate: string; updated_assignments: number; reason: string }> {
      return post(`/api/v1/admin/dispatch/${id}/swap-vehicle`, body);
    },

    lookupCenterPassengers(
      q: string,
      reason: "COMPLAINT" | "CARD" | "DEBT" | "CONCESSION" | "REVIEW_FLAG",
    ): Promise<{
      items: Array<{
        user_id: string;
        short_name: string;
        phone_masked: string;
        status: string;
      }>;
    }> {
      return request(`/api/v1/admin/center/passengers/lookup${buildQuery({ q, reason })}`);
    },

    getCenterPassengerDetail(
      userId: string,
      reason: "COMPLAINT" | "CARD" | "DEBT" | "CONCESSION" | "REVIEW_FLAG",
    ): Promise<{
      user_id: string;
      short_name: string;
      full_name: string | null;
      phone_masked: string;
      status: string;
      wallet_balance: number;
      debt_balance: number;
      cards: Array<{ id: string; uid_suffix: string; status: string; card_type: string; issued_at: string }>;
      recent_transactions: Array<{ id: string; type: string; amount: number; created_at: string }>;
      history_allowed: boolean;
      recent_scans: Array<{
        id: string;
        route_ref: string | null;
        method: string;
        fare_charged: number | null;
        scanned_at: string;
        pos_result: string | null;
      }> | null;
    }> {
      return request(`/api/v1/admin/center/passengers/${userId}${buildQuery({ reason })}`);
    },

    listAdminAbsences(query?: { status?: string; company_id?: string; cursor?: string; limit?: number }): Promise<Page<StaffAbsenceItem>> {
      return request<Page<StaffAbsenceItem>>(`/api/v1/admin/absences${buildQuery(query)}`);
    },

    reviewAdminAbsence(id: string, body: { decision: "APPROVED" | "REJECTED"; reject_reason?: string }): Promise<{ id: string; status: string; affected_shifts: number }> {
      return post(`/api/v1/admin/absences/${id}/review`, body);
    },

    listPayRates(query?: { company_id?: string }): Promise<{ items: PayRateItem[] }> {
      return request<{ items: PayRateItem[] }>(`/api/v1/admin/pay-rates${buildQuery(query)}`);
    },

    createPayRate(body: { duty: "DRIVER" | "ATTENDANT" | "CASHIER"; unit: "TRIP" | "HOUR"; rate: number; valid_from: string }): Promise<PayRateItem> {
      return post<PayRateItem>("/api/v1/admin/pay-rates", body);
    },

    listPayBonusRules(query?: { company_id?: string }): Promise<{ items: PayBonusRuleItem[] }> {
      return request<{ items: PayBonusRuleItem[] }>(`/api/v1/admin/pay-bonus-rules${buildQuery(query)}`);
    },

    createPayBonusRule(body: {
      duty: "DRIVER" | "ATTENDANT" | "CASHIER";
      metric: "TRIPS" | "DAYS";
      threshold: number;
      amount: number;
      valid_from: string;
    }): Promise<PayBonusRuleItem> {
      return post<PayBonusRuleItem>("/api/v1/admin/pay-bonus-rules", body);
    },

    closePayBonusRule(id: string, body?: { valid_to?: string }): Promise<PayBonusRuleItem> {
      return post<PayBonusRuleItem>(`/api/v1/admin/pay-bonus-rules/${id}/close`, body ?? {});
    },

    listPayAdjustments(query?: {
      month?: string;
      status?: string;
      user_id?: string;
      company_id?: string;
    }): Promise<{ items: PayAdjustmentItem[] }> {
      return request<{ items: PayAdjustmentItem[] }>(`/api/v1/admin/pay-adjustments${buildQuery(query)}`);
    },

    createPayAdjustment(body: {
      user_id: string;
      month: string;
      kind: PayAdjustmentKind;
      amount: number;
      reason: string;
      corrects_id?: string;
    }): Promise<PayAdjustmentItem> {
      return post<PayAdjustmentItem>("/api/v1/admin/pay-adjustments", body);
    },

    reviewPayAdjustment(id: string, body: { decision: "APPROVED" | "REJECTED"; note?: string }): Promise<PayAdjustmentItem> {
      return post<PayAdjustmentItem>(`/api/v1/admin/pay-adjustments/${id}/review`, body);
    },

    withdrawPayAdjustment(id: string): Promise<PayAdjustmentItem> {
      return post<PayAdjustmentItem>(`/api/v1/admin/pay-adjustments/${id}/withdraw`);
    },

    voidPayAdjustment(id: string, body: { reason: string }): Promise<PayAdjustmentItem> {
      return post<PayAdjustmentItem>(`/api/v1/admin/pay-adjustments/${id}/void`, body);
    },

    getPayrollPreview(month: string, companyId?: string): Promise<PayrollPreview> {
      return request<PayrollPreview>(`/api/v1/admin/payroll/preview${buildQuery({ month, company_id: companyId })}`);
    },

    getOpsSettings(): Promise<{ settings: Record<string, string> }> {
      return request("/api/v1/admin/ops-settings");
    },

    updateOpsSettings(settings: Record<string, string>): Promise<{ settings: Record<string, string> }> {
      return request("/api/v1/admin/ops-settings", { method: "PUT", body: JSON.stringify({ settings }) });
    },

    listAdminSupportTickets(query?: { status?: string; company_id?: string; cursor?: string; limit?: number }): Promise<Page<SupportTicketItem>> {
      return request<Page<SupportTicketItem>>(`/api/v1/admin/support-tickets${buildQuery(query)}`);
    },

    createAdminSupportTicket(body: { kind: "ACCOUNT" | "DEVICE" | "NETWORK" | "OTHER"; description: string; device_id?: string; for_user_id?: string }): Promise<SupportTicketItem> {
      return post<SupportTicketItem>("/api/v1/admin/support-tickets", body);
    },

    getAdminSupportTicket(id: string): Promise<SupportTicketItem> {
      return request<SupportTicketItem>(`/api/v1/admin/support-tickets/${id}`);
    },

    runSupportTicketAction(id: string, body: SupportTicketAction): Promise<SupportTicketItem> {
      return post<SupportTicketItem>(`/api/v1/admin/support-tickets/${id}/actions`, body);
    },

    postAdminSupportMessage(id: string, body: string, imagesBase64?: string[]): Promise<SupportTicketItem> {
      return post<SupportTicketItem>(`/api/v1/admin/support-tickets/${id}/messages`, {
        body,
        ...(imagesBase64 && imagesBase64.length > 0 ? { images_base64: imagesBase64 } : {}),
      });
    },

    listUnitAuditLogs(query?: UnitAuditQuery): Promise<Page<UnitAuditLog>> {
      return request<Page<UnitAuditLog>>(`/api/v1/admin/unit-audit-logs${buildQuery(query)}`);
    },

    reportPosDeviceStatus(body: DeviceStatusReport): Promise<{ status: string }> {
      return post<{ status: string }>("/api/v1/pos/device-status", body);
    },

    listAdminLoginHistory(userId: string, query?: PageQuery): Promise<Page<LoginHistoryItem>> {
      return request<Page<LoginHistoryItem>>(`/api/v1/admin/users/${userId}/login-history${buildQuery(query)}`);
    },

    updateAdminSupportTicket(id: string, body: { status: "IN_PROGRESS" | "WAITING_MANAGER" | "RESOLVED"; resolution?: string; new_phone?: string }): Promise<SupportTicketItem> {
      return post<SupportTicketItem>(`/api/v1/admin/support-tickets/${id}/update`, body);
    },

    listCompaniesBe10(): Promise<{ items: CompanySummaryBe10[] }> {
      return request<{ items: CompanySummaryBe10[] }>("/api/v1/admin/companies");
    },

    uploadCompanyDocument(documentBase64: string): Promise<{ document_key: string; media_type: string }> {
      return post<{ document_key: string; media_type: string }>("/api/v1/admin/company-documents", {
        document_base64: documentBase64,
      });
    },

    downloadCompanyDocument(docKey: string): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/company-documents/${docKey}`, undefined, { parse: "blob" });
    },

    downloadCompanyLicenseDocument(companyId: string): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/companies/${companyId}/license-document`, undefined, { parse: "blob" });
    },

    getCompanyDetail(id: string): Promise<CompanyDetailBe10> {
      return request<CompanyDetailBe10>(`/api/v1/admin/companies/${id}`);
    },

    suspendCompany(id: string, reason: string): Promise<CompanyDetailBe10> {
      return post<CompanyDetailBe10>(`/api/v1/admin/companies/${id}/suspend`, { reason });
    },

    listCompanyContracts(id: string): Promise<{ items: CompanyContractItem[] }> {
      return request<{ items: CompanyContractItem[] }>(`/api/v1/admin/companies/${id}/contracts`);
    },

    listVehicles(query?: { company_id?: string; status?: string }): Promise<{ items: VehicleItem[] }> {
      return request<{ items: VehicleItem[] }>(`/api/v1/admin/vehicles${buildQuery(query)}`);
    },

    createVehicle(body: { plate: string; seats: number; badge_no: string; badge_expires_on: string }): Promise<VehicleItem> {
      return post<VehicleItem>("/api/v1/admin/vehicles", body);
    },

    updateVehicle(id: string, body: { seats?: number; badge_no?: string; badge_expires_on?: string; status?: "ACTIVE" | "INACTIVE"; reason?: string }): Promise<VehicleItem> {
      return request<VehicleItem>(`/api/v1/admin/vehicles/${id}`, { method: "PATCH", body: JSON.stringify(body) });
    },

    getScheduleAdherenceReport(query: { from_date: string; to_date: string; route_id?: string; company_id?: string }): Promise<ScheduleAdherenceReport> {
      return request<ScheduleAdherenceReport>(`/api/v1/admin/reports/schedule-adherence${buildQuery(query)}`);
    },

    downloadScheduleAdherenceReport(query: { from_date: string; to_date: string; route_id?: string; company_id?: string }): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/reports/schedule-adherence/export${buildQuery(query)}`, undefined, { parse: "blob" });
    },

    getOfflineSyncReport(query: { from_date: string; to_date: string; company_id?: string }): Promise<OfflineSyncReport> {
      return request<OfflineSyncReport>(`/api/v1/admin/reports/offline-sync${buildQuery(query)}`);
    },

    downloadOfflineSyncReport(query: { from_date: string; to_date: string; company_id?: string }): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/reports/offline-sync/export${buildQuery(query)}`, undefined, { parse: "blob" });
    },

    getCounterCollectionsReport(query: { from_date: string; to_date: string; company_id?: string }): Promise<CounterCollectionsReport> {
      return request<CounterCollectionsReport>(`/api/v1/admin/reports/counter-collections${buildQuery(query)}`);
    },

    downloadCounterCollectionsReport(query: { from_date: string; to_date: string; company_id?: string }): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/reports/counter-collections/export${buildQuery(query)}`, undefined, { parse: "blob" });
    },

    getComplaintsReport(query: { from_date: string; to_date: string }): Promise<ComplaintsReport> {
      return request<ComplaintsReport>(`/api/v1/admin/reports/complaints${buildQuery(query)}`);
    },

    downloadComplaintsReport(query: { from_date: string; to_date: string }): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/reports/complaints/export${buildQuery(query)}`, undefined, { parse: "blob" });
    },

    getServiceQualityReport(query: { from_date: string; to_date: string; company_id?: string }): Promise<ServiceQualityReport> {
      return request<ServiceQualityReport>(`/api/v1/admin/reports/service-quality${buildQuery(query)}`);
    },

    downloadServiceQualityReport(query: { from_date: string; to_date: string; company_id?: string }): Promise<Blob> {
      return request<Blob>(`/api/v1/admin/reports/service-quality/export${buildQuery(query)}`, undefined, { parse: "blob" });
    },

    // ---------- Đợt 9: App Quầy (FE11 / BE11) ----------
    createCounterDeviceChallenge(publicKey: string): Promise<DeviceChallenge> {
      return post<DeviceChallenge>("/api/v1/counter/devices/challenge", { public_key: publicKey });
    },

    async counterLogin(body: CounterLoginRequest & { device_label?: string }): Promise<CounterLoginResponse> {
      const res = await post<CounterLoginResponse>("/api/v1/counter/auth/login", body);
      if (res.access_token && res.refresh_token) {
        inMemoryTokens = { access_token: res.access_token, refresh_token: res.refresh_token };
      }
      return res;
    },

    getCurrentCounterShift(): Promise<{ shift: CounterShiftInfo | null; assignment?: CounterAssignment | null }> {
      return request<{ shift: CounterShiftInfo | null; assignment?: CounterAssignment | null }>("/api/v1/counter/shifts/current");
    },

    openCounterShift(body: { opening_cash: number; device_time?: number }): Promise<CounterShiftInfo> {
      return post<CounterShiftInfo>("/api/v1/counter/shifts/open", body);
    },

    closeCounterShift(shiftId: string, body?: { note?: string }): Promise<CounterCloseShiftResponse> {
      return post<CounterCloseShiftResponse>(`/api/v1/counter/shifts/${shiftId}/close`, body ?? {});
    },

    listCounterPendingHandover(): Promise<{ items: CounterPendingHandoverItem[] }> {
      return request<{ items: CounterPendingHandoverItem[] }>("/api/v1/counter/shifts/pending-handover");
    },

    receiveCounterCash(
      shiftId: string,
      body: { received_cash: number; note?: string },
      idempotencyKey: string,
    ): Promise<CounterReceiveCashResponse> {
      return request<CounterReceiveCashResponse>(`/api/v1/counter/shifts/${shiftId}/receive-cash`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    requestCounterOtp(body: { phone: string; purpose: "CARD_ISSUE" | "REPORT_LOST" | "REPLACE_CARD" | "LOOKUP" }): Promise<CounterOtpRequestResponse> {
      return post<CounterOtpRequestResponse>("/api/v1/counter/customers/otp/request", body);
    },

    verifyCounterOtp(body: { challenge_id: string; otp_code: string }): Promise<CounterOtpVerifyResponse> {
      return post<CounterOtpVerifyResponse>("/api/v1/counter/customers/otp/verify", body);
    },

    lookupCounterCustomer(body: {
      reason: CounterLookupReason;
      card_uid?: string;
      phone?: string;
      otp_challenge_id?: string;
      complaint_id?: string;
      qr?: string;
    }): Promise<CounterCustomerLookupResponse> {
      return post<CounterCustomerLookupResponse>("/api/v1/counter/customers/lookup", body);
    },

    getCounterTopupSuggestions(body: {
      user_id?: string;
      card_uid?: string;
      phone?: string;
      otp_challenge_id?: string;
      amount?: number;
    }): Promise<CounterTopupSuggestionsResponse> {
      return post<CounterTopupSuggestionsResponse>("/api/v1/counter/wallet/topup-suggestions", body);
    },

    counterCashTopup(
      body: { amount: number; card_uid?: string; phone?: string; user_id?: string; otp_challenge_id?: string },
      idempotencyKey: string,
    ): Promise<CounterCashTopupResponse> {
      return request<CounterCashTopupResponse>("/api/v1/counter/wallet/cash-topup", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    getCounterIssueQuote(initialTopup: number): Promise<CounterIssueQuoteResponse> {
      return post<CounterIssueQuoteResponse>("/api/v1/counter/cards/issue-quote", { initial_topup: initialTopup });
    },

    issueCounterCard(
      body: {
        phone: string;
        otp_challenge_id: string;
        card_uid: string;
        initial_topup?: number;
        card_type?: "STANDARD" | "CONCESSION";
        managed_by_phone?: string;
        print_guide?: boolean;
      },
      idempotencyKey: string,
    ): Promise<CounterIssueCardResponse> {
      return request<CounterIssueCardResponse>("/api/v1/counter/cards/issue", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    reportLostCounterCard(
      cardId: string,
      body: { otp_challenge_id: string; reason?: string } | { cccd_number: string; reason?: string },
    ): Promise<CounterReportLostResponse> {
      return post<CounterReportLostResponse>(`/api/v1/counter/cards/${cardId}/report-lost`, body);
    },

    reissueCounterCard(
      cardId: string,
      body: { new_card_uid: string; otp_challenge_id: string; print_guide?: boolean },
      idempotencyKey: string,
    ): Promise<CounterReissueCardResponse> {
      return request<CounterReissueCardResponse>(`/api/v1/counter/cards/${cardId}/reissue`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    replaceCounterCard(
      cardId: string,
      body: { new_card_uid: string; otp_challenge_id: string; reason: string; print_guide?: boolean },
      idempotencyKey: string,
    ): Promise<CounterReplaceCardResponse> {
      return request<CounterReplaceCardResponse>(`/api/v1/counter/cards/${cardId}/replace`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    previewReturnCounterCard(cardId: string, cardDamaged = false): Promise<CounterCardReturnPreviewResponse> {
      return request<CounterCardReturnPreviewResponse>(
        `/api/v1/counter/cards/${cardId}/return-preview${buildQuery({ card_damaged: cardDamaged })}`,
      );
    },

    returnCounterCard(
      cardId: string,
      body: {
        customer_consent: boolean;
        card_damaged?: boolean;
        reason?: string;
        expected_total_paid_out?: number;
        expected_kept_in_wallet?: number;
      },
      idempotencyKey: string,
    ): Promise<CounterCardReturnResponse> {
      return request<CounterCardReturnResponse>(`/api/v1/counter/cards/${cardId}/return`, {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      });
    },

    submitCounterConcession(body: {
      user_id: string;
      school: string;
      school_year: string;
      document_base64: string;
      cccd_document_base64?: string;
    }): Promise<ConcessionApplication & { received_by?: string }> {
      return post<ConcessionApplication & { received_by?: string }>("/api/v1/counter/concession-applications", body);
    },

    verifyCounterElderlyCccd(body: {
      user_id: string;
      cccd_qr_raw: string;
      preview?: boolean;
    }): Promise<CounterElderlyVerifyResponse> {
      return post<CounterElderlyVerifyResponse>("/api/v1/counter/elderly/verify-cccd", body);
    },

    createCounterComplaint(body: {
      user_id: string;
      reason: "DOUBLE_CHARGE" | "WRONG_FARE" | "NO_EXIT_REFUND" | "NOT_MY_TRIP" | "OTHER";
      scan_log_ids: string[];
      description?: string;
    }): Promise<CounterComplaintResponse> {
      return post<CounterComplaintResponse>("/api/v1/counter/complaints", body);
    },

    // ---------- Đợt 9: Đầu đọc cửa ra (EXIT_READER) ----------
    assignExitReaderVehicle(deviceId: string, vehiclePlate: string): Promise<AdminDevice> {
      return request<AdminDevice>(`/api/v1/admin/devices/${deviceId}/assign-vehicle`, {
        method: "PUT",
        body: JSON.stringify({ vehicle_plate: vehiclePlate }),
      });
    },

    createExitReaderDeviceChallenge(publicKey: string): Promise<DeviceChallenge> {
      return post<DeviceChallenge>("/api/v1/pos/exit-reader/challenge", { public_key: publicKey });
    },

    exitReaderAuth(body: ExitReaderAuthRequest): Promise<ExitReaderAuthResponse> {
      return post<ExitReaderAuthResponse>("/api/v1/pos/exit-reader/auth", body);
    },

    getExitReaderSchedule(accessToken?: string): Promise<ExitReaderScheduleResponse> {
      return request<ExitReaderScheduleResponse>("/api/v1/pos/exit-reader/schedule", undefined, { accessToken });
    },

    exitReaderTap(
      body: ExitReaderTapRequest,
      opts?: { timeoutMs?: number; accessToken?: string },
    ): Promise<ExitReaderTapResponse> {
      return post<ExitReaderTapResponse>("/api/v1/pos/exit-reader/tap", body, {
        timeoutMs: opts?.timeoutMs ?? config.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS,
        accessToken: opts?.accessToken,
        refresh: false,
      });
    },

    exitReaderSync(
      events: ExitReaderTapRequest[],
      opts?: { timeoutMs?: number; accessToken?: string },
    ): Promise<ExitReaderSyncResponse> {
      return post<ExitReaderSyncResponse>(
        "/api/v1/pos/exit-reader/sync",
        { events },
        {
          timeoutMs: opts?.timeoutMs ?? config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
          accessToken: opts?.accessToken,
          refresh: false,
        },
      );
    },

    sendExitReaderPosition(
      body: { lat: number; lng: number; accuracy_m?: number; recorded_at?: string },
      accessToken?: string,
    ): Promise<{ ok: boolean }> {
      return post<{ ok: boolean }>("/api/v1/pos/exit-reader/positions", body, {
        timeoutMs: 3000,
        accessToken,
        refresh: false,
      });
    },

    // ---------- Đợt 10: App Nhân viên (FE12 / BE12) ----------
    getStaffMe(): Promise<StaffMe> {
      return request<StaffMe>("/api/v1/staff/me");
    },

    listStaffShifts(weekStart?: string): Promise<{ week_start: string; week_end: string; items: StaffScheduleItem[] }> {
      return request<{ week_start: string; week_end: string; items: StaffScheduleItem[] }>(
        `/api/v1/staff/shifts${buildQuery({ week_start: weekStart })}`,
      );
    },

    listStaffTrips(month: string): Promise<StaffTripsResponse> {
      return request<StaffTripsResponse>(`/api/v1/staff/trips${buildQuery({ month })}`);
    },

    getStaffPayroll(month: string): Promise<StaffPayrollResponse> {
      return request<StaffPayrollResponse>(`/api/v1/staff/payroll${buildQuery({ month })}`);
    },

    listStaffAbsences(): Promise<{ items: StaffAppAbsenceItem[] }> {
      return request<{ items: StaffAppAbsenceItem[] }>("/api/v1/staff/absences");
    },

    previewStaffAbsence(query: {
      from_date: string;
      to_date: string;
      kind: "ANNUAL" | "SICK" | "PERSONAL";
    }): Promise<StaffAbsencePreview> {
      return request<StaffAbsencePreview>(`/api/v1/staff/absences/preview${buildQuery(query)}`);
    },

    createStaffAbsence(body: {
      from_date: string;
      to_date: string;
      kind: "ANNUAL" | "SICK" | "PERSONAL";
      reason: string;
      images_base64?: string[];
    }): Promise<StaffAppAbsenceItem> {
      return post<StaffAppAbsenceItem>("/api/v1/staff/absences", body);
    },

    withdrawStaffAbsence(absenceId: string): Promise<StaffAppAbsenceItem> {
      return post<StaffAppAbsenceItem>(`/api/v1/staff/absences/${absenceId}/withdraw`);
    },

    listStaffSupportTickets(): Promise<{ items: StaffTicketItem[] }> {
      return request<{ items: StaffTicketItem[] }>("/api/v1/staff/support-tickets");
    },

    createStaffSupportTicket(body: {
      kind: StaffTicketItem["kind"];
      description: string;
      device_id?: string;
      images_base64?: string[];
    }): Promise<StaffTicketItem> {
      return post<StaffTicketItem>("/api/v1/staff/support-tickets", body);
    },

    addStaffTicketNote(ticketId: string, note: string, imagesBase64?: string[]): Promise<StaffTicketItem> {
      return post<StaffTicketItem>(`/api/v1/staff/support-tickets/${ticketId}/notes`, {
        note,
        ...(imagesBase64?.length ? { images_base64: imagesBase64 } : {}),
      });
    },

    reopenStaffSupportTicket(ticketId: string, reason?: string): Promise<StaffTicketItem> {
      return post<StaffTicketItem>(`/api/v1/staff/support-tickets/${ticketId}/reopen`, { reason });
    },

    // --- Mốc 4: Báo xuống xe lên POS ---
    createExitSignal(body: ExitSignalRequest): Promise<ExitSignalResponse> {
      return post<ExitSignalResponse>("/api/v1/passenger/exit-signals", body);
    },

    getExitSignal(signalId: string): Promise<ExitSignalResponse> {
      return request<ExitSignalResponse>(`/api/v1/passenger/exit-signals/${encodeURIComponent(signalId)}`);
    },

    listPosExitSignals(tripId: string): Promise<PosExitSignalsResponse> {
      return request<PosExitSignalsResponse>(`/api/v1/pos/exit-signals${buildQuery({ trip_id: tripId })}`);
    },

    // --- Mốc 4: Báo xe đón ---
    createPickup(body: PickupCreateRequest): Promise<PickupResponse> {
      return post<PickupResponse>("/api/v1/passenger/pickup-requests", body);
    },

    getPickup(requestId: string): Promise<PickupResponse> {
      return request<PickupResponse>(`/api/v1/passenger/pickup-requests/${encodeURIComponent(requestId)}`);
    },

    closePickup(requestId: string, reason: PickupCloseReason): Promise<PickupResponse> {
      return post<PickupResponse>(`/api/v1/passenger/pickup-requests/${encodeURIComponent(requestId)}/close`, { reason });
    },

    listPosPickups(tripId: string, stopSeq: number): Promise<PosPickupsResponse> {
      return request<PosPickupsResponse>(`/api/v1/pos/pickup-requests${buildQuery({ trip_id: tripId, stop_seq: stopSeq })}`);
    },

    getWalkRoute(body: JourneySearchRequest): Promise<WalkRouteResponse> {
      return post<WalkRouteResponse>("/api/v1/passenger/public/walk-route", body);
    },

    // --- Mốc 4: Tìm địa điểm, gợi ý tuyến, đường tuyến ---
    searchPlaces(body: PlaceSearchRequest): Promise<PlaceSearchResponse> {
      return post<PlaceSearchResponse>("/api/v1/passenger/public/places/search", body);
    },

    searchJourneys(body: JourneySearchRequest): Promise<JourneySearchResponse> {
      return post<JourneySearchResponse>("/api/v1/passenger/public/journeys/search", body);
    },

    getRouteShape(routeId: string, direction: "OUT" | "BACK" = "OUT"): Promise<RouteShapeResponse> {
      return request<RouteShapeResponse>(
        `/api/v1/passenger/public/routes/${encodeURIComponent(routeId)}/shape${buildQuery({ direction })}`,
      );
    },

    raisePosIncident(body: RaiseIncidentRequest): Promise<Incident> {
      return post<Incident>("/api/v1/pos/incidents", body);
    },

    updatePosIncident(id: string, body: UpdateIncidentRequest): Promise<Incident> {
      return post<Incident>(`/api/v1/pos/incidents/${encodeURIComponent(id)}`, body);
    },

    getPosIncident(id: string): Promise<Incident> {
      return request<Incident>(`/api/v1/pos/incidents/${encodeURIComponent(id)}`);
    },

    listOpenIncidents(): Promise<{ items: Incident[] }> {
      return request<{ items: Incident[] }>("/api/v1/admin/incidents");
    },

    listIncidentHistory(query: IncidentHistoryQuery = {}): Promise<Page<Incident>> {
      return request<Page<Incident>>(`/api/v1/admin/incidents/history${buildQuery({ ...query })}`);
    },

    ackIncident(id: string): Promise<Incident> {
      return post<Incident>(`/api/v1/admin/incidents/${encodeURIComponent(id)}/ack`);
    },

    resolveIncident(id: string, note: string, falseAlarm = false): Promise<Incident> {
      return post<Incident>(`/api/v1/admin/incidents/${encodeURIComponent(id)}/resolve`, { note, false_alarm: falseAlarm });
    },

    updateTimetable(id: string, body: UpdateTimetablePayload): Promise<TimetableItem> {
      return request<TimetableItem>(`/api/v1/admin/timetables/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },

    deleteTimetable(id: string): Promise<DeleteTimetableResult> {
      return request<DeleteTimetableResult>(`/api/v1/admin/timetables/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },

    importTimetablesCsv(csvText: string, dryRun = true): Promise<TimetableCsvImportResult> {
      return post<TimetableCsvImportResult>("/api/v1/admin/timetables/import-csv", { csv_text: csvText, dry_run: dryRun });
    },

    // [A] hết

    getAdminDevice(deviceId: string): Promise<AdminDevice> {
      return request<AdminDevice>(`/api/v1/admin/devices/${encodeURIComponent(deviceId)}`);
    },

    listAdminDeviceHistory(deviceId: string, query?: PageQuery): Promise<Page<DeviceLifecycleEvent>> {
      return request<Page<DeviceLifecycleEvent>>(
        `/api/v1/admin/devices/${encodeURIComponent(deviceId)}/history${buildQuery(query)}`,
      );
    },

    suspendAdminDevice(deviceId: string, body: ReasonRequest): Promise<AdminDevice> {
      return post<AdminDevice>(`/api/v1/admin/devices/${encodeURIComponent(deviceId)}/suspend`, body);
    },

    unsuspendAdminDevice(deviceId: string, body: ReasonRequest): Promise<AdminDevice> {
      return post<AdminDevice>(`/api/v1/admin/devices/${encodeURIComponent(deviceId)}/unsuspend`, body);
    },

    // [B] hết

    getAdminSupportAttachment(ticketId: string, attachmentId: string): Promise<Blob> {
      return request<Blob>(
        `/api/v1/admin/support-tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
        undefined,
        { parse: "blob" },
      );
    },

    getAdminComplaintAttachment(complaintId: string, attachmentId: string): Promise<Blob> {
      return request<Blob>(
        `/api/v1/admin/complaints/${encodeURIComponent(complaintId)}/attachments/${encodeURIComponent(attachmentId)}`,
        undefined,
        { parse: "blob" },
      );
    },

    getAdminAbsenceAttachment(absenceId: string, attachmentId: string): Promise<Blob> {
      return request<Blob>(
        `/api/v1/admin/absences/${encodeURIComponent(absenceId)}/attachments/${encodeURIComponent(attachmentId)}`,
        undefined,
        { parse: "blob" },
      );
    },

    getStaffTicketAttachment(ticketId: string, attachmentId: string): Promise<Blob> {
      return request<Blob>(
        `/api/v1/staff/support-tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
        undefined,
        { parse: "blob" },
      );
    },

    getStaffAbsenceAttachment(absenceId: string, attachmentId: string): Promise<Blob> {
      return request<Blob>(
        `/api/v1/staff/absences/${encodeURIComponent(absenceId)}/attachments/${encodeURIComponent(attachmentId)}`,
        undefined,
        { parse: "blob" },
      );
    },

    getPassengerComplaintAttachment(complaintId: string, attachmentId: string): Promise<Blob> {
      return request<Blob>(
        `/api/v1/passenger/complaints/${encodeURIComponent(complaintId)}/attachments/${encodeURIComponent(attachmentId)}`,
        undefined,
        { parse: "blob" },
      );
    },

    // [C] hết

    resendStaffActivation(userId: string): Promise<ResendActivationResponse> {
      return post<ResendActivationResponse>(`/api/v1/admin/users/${encodeURIComponent(userId)}/resend-activation`);
    },

    updatePassengerMe(body: UpdatePassengerMeRequest): Promise<PassengerProfile> {
      return request<PassengerProfile>("/api/v1/passenger/me", {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },

    changePassword(client: ChangePasswordClient, body: ChangePasswordRequest): Promise<ChangePasswordResponse> {
      return post<ChangePasswordResponse>(`/api/v1/${client}/auth/change-password`, body);
    },

    // [D] hết

    listFareGroupVersions(fareGroupId: string): Promise<FareGroupVersionsResponse> {
      return request<FareGroupVersionsResponse>(`/api/v1/admin/fare-groups/${fareGroupId}/versions`);
    },

    listRouteVersions(routeId: string): Promise<RouteVersionsResponse> {
      return request<RouteVersionsResponse>(`/api/v1/admin/routes/${routeId}/versions`);
    },

    listChangeNotices(query?: { kind?: string; cursor?: string; limit?: number }): Promise<Page<ChangeNoticeItem>> {
      return request<Page<ChangeNoticeItem>>(`/api/v1/admin/change-notices${buildQuery(query)}`);
    },

    // [E] hết
  };
}
