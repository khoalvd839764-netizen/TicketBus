import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import type { AdminMe, AdminOtpRequired, TokenResponse } from "@ticketbus/api-client";
import { formatTime } from "../format";
import { createAdminApi, type AdminApi, type TokenStore } from "./api";
import { derivePrimaryRole, type PrimaryRole } from "./roles";
import { INITIAL_SESSION, sessionReducer } from "./session";

export interface AuthContextValue {
  api: AdminApi;
  adminMe: AdminMe | null;
  primaryRole: PrimaryRole | null;
  sessionConfirmed: boolean;
  sessionExpired: boolean;
  lastUsername: string;
  lastSessionHint: string | null;
  loginStep: (
    username: string,
    password: string,
    otpCode?: string,
    challengeId?: string,
  ) => Promise<TokenResponse | AdminOtpRequired>;
  confirmSession: () => void;
  logout: () => Promise<void>;
  /** Server đã tự thu hồi phiên (báo sai đơn vị): chỉ xóa phiên trong bộ nhớ. */
  endLocalSession: () => void;
  forceSessionExpired: () => void;
  clearSessionExpired: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyDeviceLabel(ua: string): string {
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Trình duyệt Web";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X/.test(ua)
      ? "macOS"
      : /Android/.test(ua)
        ? "Android"
        : /Linux/.test(ua)
          ? "Linux"
          : "máy tính";
  return `${browser} trên ${os}`;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // Token chỉ nằm trong bộ nhớ; tải lại trang phải đăng nhập lại.
  const tokens = useRef<TokenStore["current"]>(null);
  const invalidRef = useRef<() => void>(() => {});
  const [state, dispatch] = useReducer(sessionReducer, INITIAL_SESSION);
  invalidRef.current = () => dispatch({ type: "expired" });

  const [api] = useState(() =>
    createAdminApi(
      {
        mode: import.meta.env.VITE_API_MODE === "mock" ? "mock" : "real",
        baseUrl: import.meta.env.VITE_API_BASE_URL || "",
      },
      tokens,
      invalidRef,
    ),
  );

  // Chỉ bản dev: bộ điều khiển giả lập để thử mất mạng, độ trễ, hết phiên.
  useEffect(() => {
    if (import.meta.env.DEV)
      (window as unknown as { __tb?: unknown }).__tb = { api, mock: api.mock };
  }, [api]);

  const loginStep = useCallback(
    async (username: string, password: string, otpCode?: string, challengeId?: string) => {
      dispatch({ type: "attempt", username });
      const label = friendlyDeviceLabel(navigator.userAgent);
      const res = await api.staffLogin("admin", username, password, otpCode, challengeId, label);
      if (!("otp_required" in res)) {
        tokens.current = { access_token: res.access_token, refresh_token: res.refresh_token };
        const me = await api.getAdminMe();
        dispatch({ type: "signed-in", me, time: formatTime(new Date().toISOString()) });
      }
      return res;
    },
    [api],
  );

  const confirmSession = useCallback(() => dispatch({ type: "confirm" }), []);

  const endLocalSession = useCallback(() => {
    tokens.current = null;
    dispatch({ type: "signed-out" });
  }, []);

  const logout = useCallback(async () => {
    try {
      if (tokens.current) await api.logout("admin");
    } catch {
      // Mất mạng vẫn xóa phiên trên trình duyệt khi người dùng chủ động đăng xuất.
    } finally {
      endLocalSession();
    }
  }, [api, endLocalSession]);

  const forceSessionExpired = useCallback(() => {
    tokens.current = null;
    dispatch({ type: "expired" });
  }, []);

  const clearSessionExpired = useCallback(() => dispatch({ type: "signed-out" }), []);

  const value: AuthContextValue = {
    api,
    adminMe: state.me,
    primaryRole: state.me ? derivePrimaryRole(state.me.session.roles) : null,
    sessionConfirmed: state.confirmed,
    sessionExpired: state.expired,
    lastUsername: state.lastUsername,
    lastSessionHint: state.lastHint,
    loginStep,
    confirmSession,
    logout,
    endLocalSession,
    forceSessionExpired,
    clearSessionExpired,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth phải nằm trong AuthProvider");
  return ctx;
}
