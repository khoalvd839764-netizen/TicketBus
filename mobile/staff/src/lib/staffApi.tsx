import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import {
  createApiClient,
  type StaffShiftItem,
  type TokenResponse,
} from "@ticketbus/api-client";

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://10.0.2.2:8080").replace(/\/+$/, "");
const API_MODE: "real" | "mock" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";

const SECURE_TOKENS_KEY = "tb_staff_tokens_v1";
const SECURE_USER_KEY = "tb_staff_user_v1";
const SECURE_UNIT_CONFIRMED_KEY = "tb_staff_unit_confirmed_v1";
const SECURE_SHIFTS_CACHE_KEY = "tb_staff_shifts_cache_v1";

export interface StaffUserMeta {
  id: string;
  full_name: string | null;
  username?: string;
  company_name?: string | null;
  roles?: string[];
}

interface StaffShiftsCache {
  updatedAt: string;
  items: StaffShiftItem[];
}

interface StaffContextValue {
  api: ReturnType<typeof createApiClient>;
  hydrated: boolean;
  online: boolean;
  checkConnection: () => Promise<boolean>;
  session: StaffUserMeta | null;
  unitConfirmed: boolean;
  confirmUnit: () => Promise<void>;
  notice: string | null;
  setNotice: (msg: string | null) => void;
  shifts: StaffShiftItem[];
  shiftsUpdatedAt: string | null;
  shiftsLoading: boolean;
  refreshShifts: () => Promise<void>;
  applyLogin: (tokens: TokenResponse, fallbackUsername: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const StaffContext = createContext<StaffContextValue | null>(null);

export function StaffApiProvider({ children }: { children: React.ReactNode }) {
  const tokensRef = useRef<{ access_token: string; refresh_token: string } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [online, setOnline] = useState(true);
  const [session, setSession] = useState<StaffUserMeta | null>(null);
  const [unitConfirmed, setUnitConfirmed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [shifts, setShifts] = useState<StaffShiftItem[]>([]);
  const [shiftsUpdatedAt, setShiftsUpdatedAt] = useState<string | null>(null);
  const [shiftsLoading, setShiftsLoading] = useState(false);

  const persistTokens = useCallback(async (tokens: { access_token: string; refresh_token: string } | null) => {
    tokensRef.current = tokens;
    if (tokens) await SecureStore.setItemAsync(SECURE_TOKENS_KEY, JSON.stringify(tokens));
    else await SecureStore.deleteItemAsync(SECURE_TOKENS_KEY);
  }, []);

  const clearAll = useCallback(
    async (msg?: string) => {
      await persistTokens(null);
      await Promise.all([
        SecureStore.deleteItemAsync(SECURE_USER_KEY),
        SecureStore.deleteItemAsync(SECURE_UNIT_CONFIRMED_KEY),
      ]);
      setSession(null);
      setUnitConfirmed(false);
      if (msg) setNotice(msg);
    },
    [persistTokens],
  );

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: BASE_URL,
        mode: API_MODE,
        client: "staff",
        timeoutMs: 12000,
        getTokens: () => tokensRef.current,
        onTokensUpdated: (tokens) => {
          void persistTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
        },
        onSessionInvalid: () => {
          void clearAll("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
        },
      }),
    [clearAll, persistTokens],
  );

  const checkConnection = useCallback(async (): Promise<boolean> => {
    try {
      const state = await Network.getNetworkStateAsync();
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (!connected) {
        setOnline(false);
        return false;
      }
      if (API_MODE === "real") await api.health();
      setOnline(true);
      return true;
    } catch {
      setOnline(false);
      return false;
    }
  }, [api]);

  const refreshShifts = useCallback(async () => {
    if (!tokensRef.current) return;
    setShiftsLoading(true);
    try {
      const res = await api.listStaffShifts();
      const nowIso = new Date().toISOString();
      setShifts(res.items);
      setShiftsUpdatedAt(nowIso);
      setOnline(true);
      const cache: StaffShiftsCache = { updatedAt: nowIso, items: res.items };
      await SecureStore.setItemAsync(SECURE_SHIFTS_CACHE_KEY, JSON.stringify(cache));
    } catch {
      // Giữ nguyên lịch đã lưu để xem được khi mất mạng
      setOnline(false);
    } finally {
      setShiftsLoading(false);
    }
  }, [api]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [rawTokens, rawUser, rawConfirmed, rawCache] = await Promise.all([
          SecureStore.getItemAsync(SECURE_TOKENS_KEY),
          SecureStore.getItemAsync(SECURE_USER_KEY),
          SecureStore.getItemAsync(SECURE_UNIT_CONFIRMED_KEY),
          SecureStore.getItemAsync(SECURE_SHIFTS_CACHE_KEY),
        ]);
        if (rawCache) {
          const parsed = JSON.parse(rawCache) as StaffShiftsCache;
          if (active && Array.isArray(parsed.items)) {
            setShifts(parsed.items);
            setShiftsUpdatedAt(parsed.updatedAt);
          }
        }
        if (rawTokens && rawUser) {
          const parsedTokens = JSON.parse(rawTokens) as { access_token: string; refresh_token: string };
          const parsedUser = JSON.parse(rawUser) as StaffUserMeta;
          if (parsedTokens?.access_token && parsedUser?.id) {
            tokensRef.current = parsedTokens;
            if (active) {
              setSession(parsedUser);
              setUnitConfirmed(rawConfirmed === "1");
            }
          }
        }
      } catch {
        // ignore bad cache
      } finally {
        if (active) setHydrated(true);
      }
      if (active) {
        const ok = await checkConnection();
        if (ok && tokensRef.current) await refreshShifts();
      }
    })();
    return () => {
      active = false;
    };
  }, [checkConnection, refreshShifts]);

  useEffect(() => {
    const id = setInterval(() => void checkConnection(), 15000);
    return () => clearInterval(id);
  }, [checkConnection]);

  const applyLogin = useCallback(
    async (tokens: TokenResponse, fallbackUsername: string) => {
      const userObj = (tokens as unknown as { user?: { id?: string; full_name?: string | null; company_name?: string | null; roles?: string[] } }).user;
      const meta: StaffUserMeta = {
        id: userObj?.id ?? fallbackUsername,
        full_name: userObj?.full_name ?? fallbackUsername,
        username: fallbackUsername,
        company_name: userObj?.company_name ?? null,
        roles: userObj?.roles ?? [],
      };
      await persistTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
      await SecureStore.setItemAsync(SECURE_USER_KEY, JSON.stringify(meta));
      setSession(meta);
      setUnitConfirmed(false);
      setNotice(null);
      await refreshShifts();
    },
    [persistTokens, refreshShifts],
  );

  const confirmUnit = useCallback(async () => {
    await SecureStore.setItemAsync(SECURE_UNIT_CONFIRMED_KEY, "1");
    setUnitConfirmed(true);
  }, []);

  const signOut = useCallback(async () => {
    try {
      if (tokensRef.current) await api.logout("staff");
    } catch {
      // ignore network error
    }
    await clearAll();
  }, [api, clearAll]);

  return (
    <StaffContext.Provider
      value={{
        api,
        hydrated,
        online,
        checkConnection,
        session,
        unitConfirmed,
        confirmUnit,
        notice,
        setNotice,
        shifts,
        shiftsUpdatedAt,
        shiftsLoading,
        refreshShifts,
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
