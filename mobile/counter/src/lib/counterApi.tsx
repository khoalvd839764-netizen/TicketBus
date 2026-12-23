import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import {
  createApiClient,
  type CounterCustomerLookupResponse,
  type CounterLoginResponse,
  type CounterLookupReason,
  type CounterShiftInfo,
  type TokenResponse,
} from "@ticketbus/api-client";
import { generateKeyPair, getKeyInfo, isNativeKeystoreAvailable, sign } from "@ticketbus/tb-keystore";
import { formatCounterError, IdempotencyTracker } from "./counterLogic";

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://10.0.2.2:8080").replace(/\/+$/, "");
const API_MODE: "real" | "mock" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";
const KEY_ALIAS = "ticketbus_counter_device_v1";
const SECURE_TOKENS_KEY = "tb_counter_tokens_v1";
const SECURE_META_KEY = "tb_counter_meta_v1";
const SECURE_DEV_KEY_PUB = "tb_counter_dev_pub_v1";

export interface CounterUserMeta {
  id: string;
  username: string;
  full_name: string | null;
  company_id: string;
}

export interface CounterDeviceMeta {
  id?: string;
  name: string | null;
  kind: "COUNTER";
  company_name?: string;
}

export type CounterPendingState =
  | { kind: "PENDING"; enrollmentId: string; pairingCode: string; pollAfterSeconds: number; username: string; password: string }
  | { kind: "REJECTED"; reason?: string }
  | { kind: "COMPANY_MISMATCH"; deviceCompanyName?: string; userCompanyName?: string }
  | null;

interface StoredMeta {
  user: CounterUserMeta;
  device: CounterDeviceMeta;
}

interface CounterContextValue {
  api: ReturnType<typeof createApiClient>;
  mode: "real" | "mock";
  hydrated: boolean;
  online: boolean;
  checkConnection: () => Promise<boolean>;
  session: CounterUserMeta | null;
  device: CounterDeviceMeta | null;
  shift: CounterShiftInfo | null;
  shiftLoading: boolean;
  refreshShift: () => Promise<CounterShiftInfo | null>;
  setShift: (shift: CounterShiftInfo | null) => void;
  deviceState: CounterPendingState;
  setDeviceState: (s: CounterPendingState) => void;
  notice: string | null;
  setNotice: (msg: string | null) => void;
  buildProof: () => Promise<{ public_key: string; challenge_id: string; signature: string }>;
  applyLoginSuccess: (res: CounterLoginResponse) => Promise<void>;
  signOut: () => Promise<void>;

  // Customer workflow state (in-memory for current customer interaction)
  selectedReason: CounterLookupReason | null;
  setSelectedReason: (r: CounterLookupReason | null) => void;
  activeCustomer: CounterCustomerLookupResponse | null;
  setActiveCustomer: (c: CounterCustomerLookupResponse | null) => void;
  activeCardUid: string | null;
  setActiveCardUid: (uid: string | null) => void;
  activeOtpChallengeId: string | null;
  setActiveOtpChallengeId: (id: string | null) => void;
  resetCustomerFlow: () => void;

  // Idempotency trackers for money operations
  topupIdem: IdempotencyTracker;
  issueCardIdem: IdempotencyTracker;
  reissueCardIdem: IdempotencyTracker;
  replaceCardIdem: IdempotencyTracker;
  returnCardIdem: IdempotencyTracker;
}

const CounterContext = createContext<CounterContextValue | null>(null);

export function CounterApiProvider({ children }: { children: React.ReactNode }) {
  const tokensRef = useRef<{ access_token: string; refresh_token: string } | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [online, setOnline] = useState(true);
  const [session, setSession] = useState<CounterUserMeta | null>(null);
  const [device, setDevice] = useState<CounterDeviceMeta | null>(null);
  const [shift, setShift] = useState<CounterShiftInfo | null>(null);
  const [shiftLoading, setShiftLoading] = useState(false);
  const [deviceState, setDeviceState] = useState<CounterPendingState>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedReason, setSelectedReason] = useState<CounterLookupReason | null>(null);
  const [activeCustomer, setActiveCustomer] = useState<CounterCustomerLookupResponse | null>(null);
  const [activeCardUid, setActiveCardUid] = useState<string | null>(null);
  const [activeOtpChallengeId, setActiveOtpChallengeId] = useState<string | null>(null);

  const topupIdem = useMemo(() => new IdempotencyTracker(), []);
  const issueCardIdem = useMemo(() => new IdempotencyTracker(), []);
  const reissueCardIdem = useMemo(() => new IdempotencyTracker(), []);
  const replaceCardIdem = useMemo(() => new IdempotencyTracker(), []);
  const returnCardIdem = useMemo(() => new IdempotencyTracker(), []);

  const persistTokens = useCallback(async (tokens: { access_token: string; refresh_token: string } | null) => {
    tokensRef.current = tokens;
    if (tokens) {
      await SecureStore.setItemAsync(SECURE_TOKENS_KEY, JSON.stringify(tokens));
    } else {
      await SecureStore.deleteItemAsync(SECURE_TOKENS_KEY);
    }
  }, []);

  const clearSessionState = useCallback(
    async (msg?: string) => {
      await persistTokens(null);
      await SecureStore.deleteItemAsync(SECURE_META_KEY);
      setSession(null);
      setShift(null);
      setSelectedReason(null);
      setActiveCustomer(null);
      setActiveCardUid(null);
      setActiveOtpChallengeId(null);
      if (msg) setNotice(msg);
    },
    [persistTokens],
  );

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: BASE_URL,
        mode: API_MODE,
        client: "counter",
        timeoutMs: 12000,
        getTokens: () => tokensRef.current,
        onTokensUpdated: (tokens: TokenResponse) => {
          void persistTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
        },
        onSessionInvalid: () => {
          void clearSessionState("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
        },
      }),
    [clearSessionState, persistTokens],
  );

  const checkConnection = useCallback(async (): Promise<boolean> => {
    try {
      const state = await Network.getNetworkStateAsync();
      const connected = Boolean(state.isConnected && state.isInternetReachable !== false);
      if (!connected) {
        setOnline(false);
        return false;
      }
      if (API_MODE === "mock") {
        setOnline(true);
        return true;
      }
      await api.health();
      setOnline(true);
      return true;
    } catch {
      setOnline(false);
      return false;
    }
  }, [api]);

  const refreshShift = useCallback(async (): Promise<CounterShiftInfo | null> => {
    if (!tokensRef.current) return null;
    setShiftLoading(true);
    try {
      const res = await api.getCurrentCounterShift();
      setShift(res.shift);
      setOnline(true);
      return res.shift;
    } catch (err) {
      if (formatCounterError(err).toLowerCase().includes("mất kết nối")) setOnline(false);
      return null;
    } finally {
      setShiftLoading(false);
    }
  }, [api]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [rawTokens, rawMeta] = await Promise.all([
          SecureStore.getItemAsync(SECURE_TOKENS_KEY),
          SecureStore.getItemAsync(SECURE_META_KEY),
        ]);
        if (rawTokens && rawMeta) {
          const parsedTokens = JSON.parse(rawTokens) as { access_token: string; refresh_token: string };
          const parsedMeta = JSON.parse(rawMeta) as StoredMeta;
          if (parsedTokens?.access_token && parsedMeta?.user) {
            tokensRef.current = parsedTokens;
            if (active) {
              setSession(parsedMeta.user);
              setDevice(parsedMeta.device);
            }
          }
        }
      } catch {
        await clearSessionState();
      } finally {
        if (active) setHydrated(true);
      }
      if (active) {
        const ok = await checkConnection();
        if (ok && tokensRef.current) {
          await refreshShift();
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [checkConnection, clearSessionState, refreshShift]);

  // Real network polling every 12 seconds
  useEffect(() => {
    const id = setInterval(() => {
      void checkConnection();
    }, 12000);
    return () => clearInterval(id);
  }, [checkConnection]);

  const buildProof = useCallback(async () => {
    let publicKeyPem: string;
    if (isNativeKeystoreAvailable()) {
      let info = await getKeyInfo(KEY_ALIAS);
      if (!info) info = await generateKeyPair(KEY_ALIAS);
      publicKeyPem = info.publicKeyPem;
      const ch = await api.createCounterDeviceChallenge(publicKeyPem);
      const sig = await sign(KEY_ALIAS, ch.nonce);
      return { public_key: publicKeyPem, challenge_id: ch.challenge_id, signature: sig.signatureBase64 };
    }
    if (API_MODE === "mock") {
      let pub = await SecureStore.getItemAsync(SECURE_DEV_KEY_PUB);
      if (!pub) {
        pub = "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEMockCounterDevicePublicKey0000\n-----END PUBLIC KEY-----";
        await SecureStore.setItemAsync(SECURE_DEV_KEY_PUB, pub);
      }
      const ch = await api.createCounterDeviceChallenge(pub);
      return { public_key: pub, challenge_id: ch.challenge_id, signature: "mock-signature-dev-only" };
    }
    throw new Error("Thiết bị cần Keystore phần cứng (bản build Android) để xác thực máy quầy.");
  }, [api]);

  const applyLoginSuccess = useCallback(
    async (res: CounterLoginResponse) => {
      if (!res.access_token || !res.refresh_token || !res.user) {
        throw new Error("Phản hồi đăng nhập thiếu thông tin phiên.");
      }
      const meta: StoredMeta = {
        user: res.user,
        device: {
          id: res.device.id,
          name: res.device.name,
          kind: "COUNTER",
          company_name: res.device.company_name,
        },
      };
      await persistTokens({ access_token: res.access_token, refresh_token: res.refresh_token });
      await SecureStore.setItemAsync(SECURE_META_KEY, JSON.stringify(meta));
      setSession(meta.user);
      setDevice(meta.device);
      setDeviceState(null);
      setNotice(null);
      await refreshShift();
    },
    [persistTokens, refreshShift],
  );

  const signOut = useCallback(async () => {
    try {
      if (tokensRef.current) await api.logout("counter");
    } catch {
      // ignore network error on logout; clear local credentials anyway
    }
    await clearSessionState();
  }, [api, clearSessionState]);

  const resetCustomerFlow = useCallback(() => {
    setSelectedReason(null);
    setActiveCustomer(null);
    setActiveCardUid(null);
    setActiveOtpChallengeId(null);
    topupIdem.clear();
    issueCardIdem.clear();
    reissueCardIdem.clear();
    replaceCardIdem.clear();
    returnCardIdem.clear();
  }, [issueCardIdem, reissueCardIdem, replaceCardIdem, returnCardIdem, topupIdem]);

  const value: CounterContextValue = {
    api,
    mode: API_MODE,
    hydrated,
    online,
    checkConnection,
    session,
    device,
    shift,
    shiftLoading,
    refreshShift,
    setShift,
    deviceState,
    setDeviceState,
    notice,
    setNotice,
    buildProof,
    applyLoginSuccess,
    signOut,
    selectedReason,
    setSelectedReason,
    activeCustomer,
    setActiveCustomer,
    activeCardUid,
    setActiveCardUid,
    activeOtpChallengeId,
    setActiveOtpChallengeId,
    resetCustomerFlow,
    topupIdem,
    issueCardIdem,
    reissueCardIdem,
    replaceCardIdem,
    returnCardIdem,
  };

  return <CounterContext.Provider value={value}>{children}</CounterContext.Provider>;
}

export function useCounterApi() {
  const ctx = useContext(CounterContext);
  if (!ctx) throw new Error("useCounterApi phải nằm trong CounterApiProvider");
  return ctx;
}
