import Constants from "expo-constants";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import { ApiError, createApiClient, type AuthTokens, type StaffScheduleItem, type TokenResponse } from "@ticketbus/api-client";
import { expoTextFiles } from "./fileStore";
import { classifyError, formatStaffError, isAccountLocked } from "./staffLogic";
import { createStaffStore, userFromSession, type StaffUserMeta, type Weeks } from "./staffStore";
import { addDays, vnDate, weekStartOf } from "./vnTime";

export type { StaffUserMeta };

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://10.0.2.2:8080").replace(/\/+$/, "");
const API_MODE: "real" | "mock" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";

const SECURE_TOKENS_KEY = "tb_staff_tokens_v1";
/** Khóa của bản cũ (lịch và thông tin người dùng từng nằm ở secure-store): xóa khi mở app. */
const LEGACY_KEYS = ["tb_staff_user_v1", "tb_staff_unit_confirmed_v1", "tb_staff_shifts_cache_v1"];

const store = createStaffStore(expoTextFiles);

interface StaffContextValue {
  api: ReturnType<typeof createApiClient>;
  hydrated: boolean;
  online: boolean;
  session: StaffUserMeta | null;
  /** null: đang đọc trên máy. */
  unitConfirmed: boolean | null;
  confirmUnit: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  notice: string | null;
  setNotice: (msg: string | null) => void;
  /** Lịch đã tải, theo ngày thứ Hai của tuần. */
  weeks: Weeks;
  shifts: StaffScheduleItem[];
  shiftsUpdatedAt: string | null;
  shiftsLoading: boolean;
  /** Lỗi khi tải lịch mà không phải mất mạng. */
  shiftsError: string | null;
  refreshShifts: () => Promise<void>;
  loadWeek: (weekStart: string) => Promise<void>;
  applyLogin: (tokens: TokenResponse, username: string) => Promise<void>;
  /** `remote = false` khi server đã tự đăng xuất mọi phiên (đổi mật khẩu). */
  signOut: (options?: { remote?: boolean }) => Promise<void>;
}

const StaffContext = createContext<StaffContextValue | null>(null);

export function StaffApiProvider({ children }: { children: React.ReactNode }) {
  const tokensRef = useRef<AuthTokens | null>(null);
  const userRef = useRef<StaffUserMeta | null>(null);
  const weeksRef = useRef<Weeks>({});
  /** Tăng khi đổi phiên, để yêu cầu đang chạy không ghi dữ liệu của người trước. */
  const epochRef = useRef(0);
  const [hydrated, setHydrated] = useState(false);
  const [online, setOnline] = useState(true);
  const [session, setSession] = useState<StaffUserMeta | null>(null);
  const [unitConfirmed, setUnitConfirmed] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [weeks, setWeeks] = useState<Weeks>({});
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftsError, setShiftsError] = useState<string | null>(null);

  const persistTokens = useCallback(async (tokens: AuthTokens | null) => {
    tokensRef.current = tokens;
    if (tokens) await SecureStore.setItemAsync(SECURE_TOKENS_KEY, JSON.stringify(tokens));
    else await SecureStore.deleteItemAsync(SECURE_TOKENS_KEY);
  }, []);

  const resetState = useCallback(() => {
    epochRef.current += 1;
    userRef.current = null;
    weeksRef.current = {};
    setSession(null);
    setUnitConfirmed(null);
    setWeeks({});
    setShiftsError(null);
    setShiftsLoading(false);
  }, []);

  const clearAll = useCallback(
    async (msg?: string) => {
      resetState();
      await persistTokens(null);
      await store.clearUserData();
      if (msg) setNotice(msg);
    },
    [persistTokens, resetState],
  );

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: BASE_URL,
        mode: API_MODE,
        client: "staff",
        appVersion: Constants.expoConfig?.version,
        timeoutMs: 12000,
        getTokens: () => tokensRef.current,
        onTokensUpdated: (tokens) => {
          void persistTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
        },
        onSessionInvalid: (err) => {
          const isLocked = isAccountLocked(err);
          const detail = err.problem.detail?.trim();
          const msg = isLocked
            ? detail || "Tài khoản đã bị khóa hoặc thu hồi quyền truy cập. Vui lòng liên hệ IT đơn vị."
            : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
          void clearAll(msg);
        },
      }),
    [clearAll, persistTokens],
  );

  /** Mất mạng thì chuyển sang ngoại tuyến; mã khóa tài khoản thì đăng xuất cưỡng bức. */
  const noteError = useCallback(
    (err: unknown) => {
      if (isAccountLocked(err)) {
        const msg =
          (err as ApiError).problem.detail?.trim() ||
          "Tài khoản đã bị khóa hoặc không còn quyền sử dụng App Nhân viên.";
        void clearAll(msg);
        return;
      }
      setOnline(classifyError(err) !== "offline");
    },
    [clearAll],
  );

  const checkConnection = useCallback(async (): Promise<boolean> => {
    try {
      const state = await Network.getNetworkStateAsync();
      if (!state.isConnected || state.isInternetReachable === false) {
        setOnline(false);
        return false;
      }
      if (API_MODE === "real") await api.health();
      setOnline(true);
      return true;
    } catch (err) {
      const reachable = classifyError(err) !== "offline";
      setOnline(reachable);
      return reachable;
    }
  }, [api]);

  const setUser = useCallback(async (user: StaffUserMeta) => {
    const epoch = epochRef.current;
    userRef.current = user;
    await store.saveUser(user);
    const confirmed = await store.isUnitConfirmed(user.id, user.company_id);
    if (epoch !== epochRef.current) return;
    setSession(user);
    setUnitConfirmed(confirmed);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!tokensRef.current || !userRef.current) return;
    const epoch = epochRef.current;
    try {
      const me = await api.getStaffMe();
      if (epoch !== epochRef.current || !userRef.current) return;
      await setUser({
        id: me.user_id,
        username: me.username ?? userRef.current.username,
        full_name: me.full_name,
        company_id: me.company_id,
        company_name: me.company_name,
        roles: me.roles,
      });
    } catch (err) {
      noteError(err);
    }
  }, [api, noteError, setUser]);

  const fetchWeeks = useCallback(
    async (weekStarts: string[]) => {
      const user = userRef.current;
      if (!tokensRef.current || !user) return;
      const epoch = epochRef.current;
      setShiftsLoading(true);
      try {
        const results = await Promise.all(weekStarts.map((ws) => api.listStaffShifts(ws)));
        if (epoch !== epochRef.current) return;
        const updatedAt = new Date().toISOString();
        const next = { ...weeksRef.current };
        results.forEach((res, i) => {
          next[weekStarts[i]] = { updatedAt, items: res.items };
        });
        weeksRef.current = next;
        setWeeks(next);
        setOnline(true);
        setShiftsError(null);
        await store.saveWeeks(user.id, next);
      } catch (err) {
        if (epoch !== epochRef.current) return;
        // Giữ lịch đã lưu; chỉ mất mạng mới coi là ngoại tuyến
        noteError(err);
        setShiftsError(classifyError(err) === "offline" ? null : formatStaffError(err));
      } finally {
        if (epoch === epochRef.current) setShiftsLoading(false);
      }
    },
    [api, noteError],
  );

  const refreshShifts = useCallback(async () => {
    const current = weekStartOf(vnDate());
    await fetchWeeks([current, addDays(current, 7)]);
  }, [fetchWeeks]);

  const loadWeek = useCallback((weekStart: string) => fetchWeeks([weekStart]), [fetchWeeks]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await Promise.all(LEGACY_KEYS.map((k) => SecureStore.deleteItemAsync(k)));
        const raw = await SecureStore.getItemAsync(SECURE_TOKENS_KEY);
        const user = await store.loadUser();
        const tokens = raw ? (JSON.parse(raw) as AuthTokens) : null;
        if (active && tokens?.access_token && user?.id) {
          tokensRef.current = tokens;
          const cached = await store.loadWeeks(user.id);
          weeksRef.current = cached;
          setWeeks(cached);
          await setUser(user);
        } else {
          await store.clearUserData();
        }
      } catch {
        // dữ liệu trên máy hỏng: coi như chưa đăng nhập
      } finally {
        if (active) setHydrated(true);
      }
      if (active && (await checkConnection()) && tokensRef.current) {
        await refreshProfile();
        await refreshShifts();
      }
    })();
    return () => {
      active = false;
    };
  }, [checkConnection, refreshProfile, refreshShifts, setUser]);

  useEffect(() => {
    const id = setInterval(() => void checkConnection(), 15000);
    return () => clearInterval(id);
  }, [checkConnection]);

  const applyLogin = useCallback(
    async (tokens: TokenResponse, username: string) => {
      await clearAll();
      await persistTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
      setNotice(null);
      await setUser(userFromSession(tokens.session, username));
      await refreshProfile();
      await refreshShifts();
    },
    [clearAll, persistTokens, refreshProfile, refreshShifts, setUser],
  );

  const confirmUnit = useCallback(async () => {
    const user = userRef.current;
    if (!user) return;
    await store.confirmUnit(user.id, user.company_id);
    setUnitConfirmed(true);
  }, []);

  const signOut = useCallback(
    async ({ remote = true }: { remote?: boolean } = {}) => {
      try {
        if (remote && tokensRef.current) await api.logout("staff");
      } catch {
        // mất mạng vẫn xóa dữ liệu trên máy
      }
      await clearAll();
      setNotice(null);
    },
    [api, clearAll],
  );

  const shifts = useMemo(() => Object.values(weeks).flatMap((w) => w.items), [weeks]);
  const shiftsUpdatedAt = weeks[weekStartOf(vnDate())]?.updatedAt ?? null;

  return (
    <StaffContext.Provider
      value={{
        api,
        hydrated,
        online,
        session,
        unitConfirmed,
        confirmUnit,
        refreshProfile,
        notice,
        setNotice,
        weeks,
        shifts,
        shiftsUpdatedAt,
        shiftsLoading,
        shiftsError,
        refreshShifts,
        loadWeek,
        applyLogin,
        signOut,
      }}
    >
      {children}
    </StaffContext.Provider>
  );
}

export function useStaffApi() {
  const ctx = useContext(StaffContext);
  if (!ctx) throw new Error("useStaffApi phải nằm trong StaffApiProvider");
  return ctx;
}
