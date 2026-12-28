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
import { readRemembered, writeRemembered } from "./remembered";
import { derivePrimaryRole, type PrimaryRole } from "./roles";
import { INITIAL_SESSION, sessionReducer } from "./session";

export interface AuthContextValue {
  api: AdminApi;
  /** Đang khôi phục phiên sau khi tải lại trang. */
  restoring: boolean;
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
    rememberBrowser?: boolean,
  ) => Promise<TokenResponse | AdminOtpRequired>;
  confirmSession: () => void;
  logout: () => Promise<void>;
  /** Server đã tự thu hồi phiên (báo sai đơn vị): chỉ xóa phiên trên trình duyệt. */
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
  // Access token chỉ nằm trong bộ nhớ; tải lại trang thì xin lại bằng cookie HttpOnly.
  const tokens = useRef<TokenStore["current"]>(null);
  const invalidRef = useRef<() => void>(() => {});
  const [state, dispatch] = useReducer(sessionReducer, INITIAL_SESSION);
  const [restoring, setRestoring] = useState(
    () => import.meta.env.VITE_API_MODE !== "mock" && readRemembered() !== null,
  );
  const restoreStarted = useRef(false);
  invalidRef.current = () => {
    writeRemembered(null);
    // BUG-034: Redirect URL về /login khi phiên hết hạn
    if (typeof window !== "undefined" && window.location.pathname !== "/login") {
      window.history.replaceState({}, "", "/login");
    }
    // Mở lại trang khi phiên đã hết thì về màn đăng nhập thường
    if (!restoring) dispatch({ type: "expired" });
  };

  // BUG-034: Idle timeout 30 phút không thao tác tự khóa phiên
  useEffect(() => {
    if (!state.me) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reset = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        tokens.current = null;
        invalidRef.current();
      }, 30 * 60_000);
    };
    reset();
    const events = ["mousemove", "keydown", "click", "scroll"] as const;
    for (const ev of events) window.addEventListener(ev, reset, { passive: true });
    return () => {
      if (timer) clearTimeout(timer);
      for (const ev of events) window.removeEventListener(ev, reset);
    };
  }, [state.me]);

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

  useEffect(() => {
    if (!restoring || restoreStarted.current) return;
    restoreStarted.current = true;
    const saved = readRemembered();
    void (async () => {
      try {
        await api.refreshToken("admin", "");
        const me = await api.getAdminMe();
        dispatch({ type: "signed-in", me, time: saved?.time ?? "" });
        if (saved?.confirmed) dispatch({ type: "confirm" });
      } catch {
        tokens.current = null; // hết phiên hoặc mất mạng: hiện màn đăng nhập
      } finally {
        setRestoring(false);
      }
    })();
  }, [api, restoring]);

  const loginStep = useCallback(
    async (
      username: string,
      password: string,
      otpCode?: string,
      challengeId?: string,
      rememberBrowser?: boolean,
    ) => {
      dispatch({ type: "attempt", username });
      const label = friendlyDeviceLabel(navigator.userAgent);
      const res = await api.staffLogin(
        "admin",
        username,
        password,
        otpCode,
        challengeId,
        label,
        rememberBrowser,
      );
      if (!("otp_required" in res)) {
        const me = await api.getAdminMe();
        const time = formatTime(new Date().toISOString());
        writeRemembered({ confirmed: false, time });
        dispatch({ type: "signed-in", me, time });
      }
      return res;
    },
    [api],
  );

  const confirmSession = useCallback(() => {
    const saved = readRemembered();
    if (saved) writeRemembered({ ...saved, confirmed: true });
    dispatch({ type: "confirm" });
  }, []);

  const endLocalSession = useCallback(() => {
    tokens.current = null;
    writeRemembered(null);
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
    writeRemembered(null);
    dispatch({ type: "expired" });
  }, []);

  const clearSessionExpired = useCallback(() => dispatch({ type: "signed-out" }), []);

  const value: AuthContextValue = {
    api,
    restoring,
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
