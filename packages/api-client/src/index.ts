export type ClientKind = "passenger" | "pos" | "counter" | "staff" | "admin";

export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  detail: string;
  code: string;
}

export interface HealthResponse {
  status: "ok";
  service: string;
  env: string;
  db: "ok" | "error";
  mode?: "mock" | "real";
}

export interface SessionInfo {
  session_id: string;
  user_id: string;
  full_name: string | null;
  phone_masked: string;
  roles: Array<{ role: string; scope: string | null }>;
  company_id: string | null;
  device_label: string | null;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  session: SessionInfo;
}

export interface OtpRequestResponse {
  challenge_id: string;
  expires_in: number;
  dev_otp?: string;
}

export interface ApiClientConfig {
  baseUrl: string;
  mode: "mock" | "real";
}

export class ApiError extends Error {
  public readonly problem: ProblemDetail;

  constructor(problem: ProblemDetail) {
    super(problem.detail || problem.title);
    this.name = "ApiError";
    this.problem = problem;
  }
}

export function createApiClient(config: ApiClientConfig) {
  const base = config.baseUrl.replace(/\/+$/, "");

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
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
        // ignore JSON parse failure
      }
      throw new ApiError(problem);
    }
    return (await res.json()) as T;
  }

  return {
    mode: config.mode,
    baseUrl: base,

    async health(): Promise<HealthResponse> {
      if (config.mode === "mock") {
        return { status: "ok", service: "ticketbus-mock", env: "mock", db: "ok", mode: "mock" };
      }
      const data = await request<HealthResponse>("/api/v1/health");
      return { ...data, mode: "real" };
    },

    async requestPassengerOtp(phone: string): Promise<OtpRequestResponse> {
      if (config.mode === "mock") {
        return { challenge_id: "mock-challenge-id", expires_in: 300, dev_otp: "123456" };
      }
      return request<OtpRequestResponse>("/api/v1/passenger/auth/otp/request", {
        method: "POST",
        body: JSON.stringify({ phone }),
      });
    },

    async verifyPassengerOtp(
      phone: string,
      challengeId: string,
      code: string,
    ): Promise<TokenResponse> {
      if (config.mode === "mock") {
        return {
          access_token: "mock-access-token",
          refresh_token: "mock-refresh-token",
          token_type: "bearer",
          expires_in: 900,
          session: {
            session_id: "mock-session-id",
            user_id: "mock-passenger-id",
            full_name: "Khách Demo",
            phone_masked: "091***0001",
            roles: [{ role: "PASSENGER", scope: null }],
            company_id: null,
            device_label: "Mock Device",
          },
        };
      }
      return request<TokenResponse>("/api/v1/passenger/auth/otp/verify", {
        method: "POST",
        body: JSON.stringify({ phone, challenge_id: challengeId, code }),
      });
    },

    async staffLogin(
      client: Exclude<ClientKind, "passenger">,
      username: string,
      password: string,
      otpCode?: string,
      challengeId?: string,
    ): Promise<TokenResponse | { otp_required: true; challenge_id: string; dev_otp?: string }> {
      if (config.mode === "mock") {
        if (client === "admin" && !otpCode) {
          return { otp_required: true, challenge_id: "mock-admin-otp", dev_otp: "654321" };
        }
        return {
          access_token: "mock-staff-token",
          refresh_token: "mock-staff-refresh",
          token_type: "bearer",
          expires_in: 900,
          session: {
            session_id: "mock-staff-session",
            user_id: "mock-staff-id",
            full_name: username,
            phone_masked: "090***0001",
            roles: [
              client === "admin"
                ? { role: "ADMIN", scope: null }
                : { role: "CREW", scope: null },
            ],
            company_id: null,
            device_label: "Mock Client",
          },
        };
      }
      return request(`/api/v1/${client}/auth/login`, {
        method: "POST",
        body: JSON.stringify({
          username,
          password,
          otp_code: otpCode,
          challenge_id: challengeId,
        }),
      });
    },
  };
}
