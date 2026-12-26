import Constants from "expo-constants";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  ApiError,
  createApiClient,
  type AuthTokens,
  type OtpChallenge,
  type OtpProof,
  type SessionInfo,
  type TokenResponse,
} from "@ticketbus/api-client";
import { generateKeyPair, getKeyInfo, sign } from "@ticketbus/tb-keystore";
import { KeystoreError, registerDevice } from "../logic/device";
import { clockIsOff } from "../logic/qr";
import { createIntentKeys, type IntentKeys } from "../logic/topupIntent";
import {
  clearAll,
  clearRegistration,
  loadSession,
  loadTokens,
  saveRegistration,
  saveSession,
  saveTokens,
} from "./storage";

export interface PendingOtp {
  phone: string;
  challengeId: string;
  devOtp?: string;
  /** Lúc gửi và thời hạn, để đếm ngược. */
  sentAt: number;
  expiresIn: number;
}

export const pendingOtpFrom = (phone: string, res: OtpChallenge): PendingOtp => ({
  phone,
  challengeId: res.challenge_id,
  devOtp: res.dev_otp,
  sentAt: Date.now(),
  expiresIn: res.expires_in,
});

export type DeviceOutcome =
  | { kind: "registered"; refreshSeconds: number; clockOff: boolean }
  | { kind: "change_required" };

const deviceLabel = () => (Platform.constants as { Model?: string }).Model || "Điện thoại Android";

interface PassengerCtxValue {
  api: ReturnType<typeof createApiClient>;
  hydrated: boolean;
  session: SessionInfo | null;
  pendingOtp: PendingOtp | null;
  setPendingOtp: (v: PendingOtp | null) => void;
  applyLogin: (res: TokenResponse) => Promise<void>;
  signOut: () => Promise<void>;
  /** Đăng ký máy này cho tài khoản; ném lỗi nếu Keystore hoặc server không làm được. */
  registerThisDevice: (userId: string, change?: OtpProof) => Promise<DeviceOutcome>;
  topupKeys: IntentKeys;
  /** Khóa mua vé kỳ, giữ tới khi có kết quả dứt khoát. */
  passKeys: IntentKeys;
}

const PassengerCtx = createContext<PassengerCtxValue | null>(null);

export function formatApiError(err: unknown): { message: string; isOffline: boolean; code?: string } {
  if (err instanceof KeystoreError) return { message: err.message, isOffline: false };
  if (err instanceof ApiError) {
    const code = err.problem.code;
    const isOffline = code === "NETWORK_ERROR" || code === "TIMEOUT_ERROR";
    if (isOffline) {
      return { message: "Không có kết nối mạng. Vui lòng kiểm tra Wi-Fi hoặc 4G rồi thử lại.", isOffline: true, code };
    }
    return { message: err.problem.detail || err.problem.title || "Đã có lỗi xảy ra.", isOffline: false, code };
  }
  return { message: "Đã có lỗi xảy ra. Vui lòng thử lại.", isOffline: false };
}

export function PassengerApiProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [pendingOtp, setPendingOtp] = useState<PendingOtp | null>(null);
  const tokensRef = useRef<AuthTokens | null>(null);
  const userIdRef = useRef<string>();
  const topupKeys = useMemo(
    () => createIntentKeys(() => `pax-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
    [],
  );

  const passKeys = useMemo(
    () => createIntentKeys(() => `pass-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`),
    [],
  );

  const forget = useCallback(async () => {
    const userId = userIdRef.current;
    userIdRef.current = undefined;
    tokensRef.current = null;
    topupKeys.clear();
    passKeys.clear();
    setSession(null);
    await clearAll(userId);
  }, [topupKeys, passKeys]);

  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL || "http://10.0.2.2:8080";
  const mode: "mock" | "real" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl,
        mode,
        client: "passenger",
        appVersion: Constants.expoConfig?.version,
        getTokens: () => tokensRef.current,
        onTokensUpdated: (res) => {
          tokensRef.current = { access_token: res.access_token, refresh_token: res.refresh_token };
          userIdRef.current = res.session.user_id;
          setSession(res.session);
          void saveTokens(tokensRef.current);
          void saveSession(res.session);
        },
        onSessionInvalid: () => void forget(),
      }),
    [baseUrl, mode, forget],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const [t, s] = await Promise.all([loadTokens(), loadSession()]);
      if (!active) return;
      tokensRef.current = t;
      userIdRef.current = t ? s?.user_id : undefined;
      setSession(t ? s : null);
      setHydrated(true);
    })();
    return () => {
      active = false;
    };
  }, []);

  const applyLogin = useCallback(async (res: TokenResponse) => {
    tokensRef.current = { access_token: res.access_token, refresh_token: res.refresh_token };
    userIdRef.current = res.session.user_id;
    setSession(res.session);
    await Promise.all([saveTokens(tokensRef.current), saveSession(res.session)]);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout("passenger");
    } catch {
      // Mất mạng vẫn đăng xuất trên máy
    } finally {
      await forget();
    }
  }, [api, forget]);

  const registerThisDevice = useCallback(
    async (userId: string, change?: OtpProof): Promise<DeviceOutcome> => {
      try {
        const device = await registerDevice(
          { getKeyInfo, generateKeyPair, sign },
          api,
          // Mỗi tài khoản một khóa, để hai người dùng chung máy không trùng khóa
          `tb_pax_${userId}`,
          deviceLabel(),
          change,
        );
        await saveRegistration(userId, {
          refreshSeconds: device.qr_refresh_seconds,
          certificate: device.certificate,
          clockOffsetMs: Date.parse(device.server_time) - Date.now(),
        });
        return {
          kind: "registered",
          refreshSeconds: device.qr_refresh_seconds,
          clockOff: clockIsOff(device.server_time, Date.now()),
        };
      } catch (err) {
        if (err instanceof ApiError && err.problem.code === "DEVICE_CHANGE_REQUIRED") {
          await clearRegistration(userId);
          return { kind: "change_required" };
        }
        throw err;
      }
    },
    [api],
  );

  const value = useMemo(
    () => ({ api, hydrated, session, pendingOtp, setPendingOtp, applyLogin, signOut, registerThisDevice, topupKeys, passKeys }),
    [api, hydrated, session, pendingOtp, applyLogin, signOut, registerThisDevice, topupKeys, passKeys],
  );

  return <PassengerCtx.Provider value={value}>{children}</PassengerCtx.Provider>;
}

export function usePassengerApi(): PassengerCtxValue {
  const ctx = useContext(PassengerCtx);
  if (!ctx) throw new Error("Missing PassengerApiProvider");
  return ctx;
}

/** Chống bấm đúp: khóa thao tác cho tới khi Promise kết thúc. */
export function useSingleAction<T extends unknown[]>(fn: (...args: T) => Promise<void>) {
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (...args: T) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      try {
        await fn(...args);
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [fn],
  );

  return { run, busy };
}
