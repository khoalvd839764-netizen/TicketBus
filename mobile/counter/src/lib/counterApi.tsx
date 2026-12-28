import Constants from "expo-constants";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import * as Network from "expo-network";
import * as SecureStore from "expo-secure-store";
import {
  createApiClient,
  type CounterAssignment,
  type CounterCustomerLookupResponse,
  type CounterLoginResponse,
  type CounterLookupReason,
  type CounterShiftInfo,
  type TokenResponse,
  uuid7,
} from "@ticketbus/api-client";
import { generateKeyPair, getKeyInfo, isNativeKeystoreAvailable, sign } from "@ticketbus/tb-keystore";
import {
  DEVICE_SUSPENDED_MESSAGE,
  errorCode,
  formatCounterError,
  isAmbiguousNetworkError,
  isCounterDeviceSuspended,
} from "./counterLogic";
import {
  MoneyOpRunner,
  PendingOpError,
  type MoneyOp,
  type MoneyOutcome,
  type MoneyResult,
  type MoneyResults,
  type PendingRecord,
  type PendingStore,
} from "./moneyOps";
import { addEntropy, randomBytes } from "./random";

const BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://10.0.2.2:8080").replace(/\/+$/, "");
const API_MODE: "real" | "mock" = process.env.EXPO_PUBLIC_API_MODE === "mock" ? "mock" : "real";
const KEY_ALIAS = "ticketbus_counter_device_v1";
const SECURE_TOKENS_KEY = "tb_counter_tokens_v1";
const SECURE_META_KEY = "tb_counter_meta_v1";
const SECURE_DEV_KEY_PUB = "tb_counter_dev_pub_v1";
/** Tên máy, đơn vị giữ lại sau khi đăng xuất (U5). */
const SECURE_DEVICE_KEY = "tb_counter_device_meta_v1";
const pendingKey = (userId: string) => `tb_counter_pending_${userId}`;

const pendingStore: PendingStore = {
  async load(userId) {
    const raw = await SecureStore.getItemAsync(pendingKey(userId));
    return raw ? (JSON.parse(raw) as PendingRecord) : null;
  },
  save: (record) => SecureStore.setItemAsync(pendingKey(record.userId), JSON.stringify(record)),
  remove: (userId) => SecureStore.deleteItemAsync(pendingKey(userId)),
};

export interface MoneyView {
  title: string;
  kind: MoneyOp["kind"];
  op: MoneyOp;
  /** sending: đang chờ; unknown: chưa rõ; resolved: đã hỏi lại được. */
  phase: "sending" | "unknown" | "resolved";
  error?: string;
  errorCode?: string | null;
  result?: MoneyResult;
}

export interface ActiveOtp {
  id: string;
  purpose: "LOOKUP" | "REPORT_LOST" | "REPLACE_CARD";
}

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
  | { kind: "COMPANY_MISMATCH"; deviceCompanyName?: string; userCompanyName?: string; username?: string }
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
  saveDeviceMeta: (next: CounterDeviceMeta) => Promise<void>;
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
  /** false: còn giao dịch chưa rõ kết quả nên chưa đăng xuất. */
  signOut: () => Promise<boolean>;
  assignment: CounterAssignment | null;

  // Customer workflow state (in-memory for current customer interaction)
  selectedReason: CounterLookupReason | null;
  setSelectedReason: (r: CounterLookupReason | null) => void;
  activeCustomer: CounterCustomerLookupResponse | null;
  setActiveCustomer: (c: CounterCustomerLookupResponse | null) => void;
  activeCardUid: string | null;
  setActiveCardUid: (uid: string | null) => void;
  activeOtp: ActiveOtp | null;
  setActiveOtp: (otp: ActiveOtp | null) => void;
  resetCustomerFlow: () => void;

  // Mọi thao tác tiền đi qua đây (xem lib/moneyOps.ts)
  money: MoneyView | null;
  runMoney: <K extends MoneyOp["kind"]>(
    title: string,
    op: Extract<MoneyOp, { kind: K }>,
  ) => Promise<MoneyOutcome<MoneyResults[K]>>;
  retryMoney: () => Promise<void>;
  acknowledgeMoney: () => void;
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
  const [activeOtp, setActiveOtp] = useState<ActiveOtp | null>(null);
  const [assignment, setAssignment] = useState<CounterAssignment | null>(null);
  const [money, setMoney] = useState<MoneyView | null>(null);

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
      setActiveOtp(null);
      setMoney(null); // bản lưu trên máy giữ nguyên, đăng nhập lại đúng tài khoản sẽ hỏi lại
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
        appVersion: Constants.expoConfig?.version,
        timeoutMs: 12000,
        getTokens: () => tokensRef.current,
        onTokensUpdated: (tokens: TokenResponse) => {
          void persistTokens({ access_token: tokens.access_token, refresh_token: tokens.refresh_token });
        },
        onSessionInvalid: (err) => {
          void clearSessionState(
            isCounterDeviceSuspended(err)
              ? DEVICE_SUSPENDED_MESSAGE
              : "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
          );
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
      setAssignment(res.assignment ?? null);
      setOnline(true);
      return res.shift;
    } catch (err) {
      if (isCounterDeviceSuspended(err)) {
        void clearSessionState(DEVICE_SUSPENDED_MESSAGE);
      } else if (formatCounterError(err).toLowerCase().includes("mất kết nối")) {
        setOnline(false);
      }
      return null;
    } finally {
      setShiftLoading(false);
    }
  }, [api, clearSessionState]);

  const runner = useMemo(
    () =>
      new MoneyOpRunner(
        pendingStore,
        ({ key, op }) => {
          switch (op.kind) {
            case "TOPUP":
              return api.counterCashTopup(op.body, key);
            case "ISSUE":
              return api.issueCounterCard(op.body, key);
            case "REISSUE":
              return api.reissueCounterCard(op.cardId, op.body, key);
            case "REPLACE":
              return api.replaceCounterCard(op.cardId, op.body, key);
            case "RETURN":
              return api.returnCounterCard(op.cardId, op.body, key);
            case "RECEIVE":
              return api.receiveCounterCash(op.shiftId, op.body, key);
          }
        },
        () => uuid7(randomBytes),
      ),
    [api],
  );

  // Đăng nhập lại / mở lại app: còn thao tác chờ thì hiện màn kiểm tra trước khi phục vụ tiếp
  const userId = session?.id ?? null;
  useEffect(() => {
    if (!userId) {
      runner.reset();
      return;
    }
    void runner.restore(userId).then((record) => {
      if (record) setMoney({ title: record.title, kind: record.op.kind, op: record.op, phase: "unknown" });
    });
  }, [runner, userId]);

  const runMoney = useCallback(
    async <K extends MoneyOp["kind"]>(title: string, op: Extract<MoneyOp, { kind: K }>) => {
      if (!userId) throw new Error("Chưa đăng nhập.");
      const view = { title, kind: op.kind, op };
      setMoney({ ...view, phase: "sending" });
      let outcome: MoneyOutcome<MoneyResults[K]>;
      try {
        outcome = await runner.run<K>(userId, title, op);
      } catch (error) {
        const record = runner.current();
        if (error instanceof PendingOpError && record) {
          setMoney({ title: record.title, kind: record.op.kind, op: record.op, phase: "unknown" });
        } else {
          setMoney(null);
        }
        return { status: "failed", error } as MoneyOutcome<MoneyResults[K]>;
      }
      if (outcome.status === "unknown") {
        setMoney({ ...view, phase: "unknown", error: formatCounterError(outcome.error) });
        if (isAmbiguousNetworkError(outcome.error)) void checkConnection();
      } else {
        setMoney(null);
        // Quỹ ca lấy lại từ server, không tự cộng trừ
        void refreshShift();
      }
      return outcome;
    },
    [checkConnection, refreshShift, runner, userId],
  );

  const retryMoney = useCallback(async () => {
    const record = runner.current();
    if (!record) return;
    const view = { title: record.title, kind: record.op.kind, op: record.op };
    setMoney({ ...view, phase: "sending" });
    let outcome: MoneyOutcome;
    try {
      outcome = await runner.retry();
    } catch {
      return; // đang có lượt hỏi khác
    }
    if (outcome.status === "done") {
      setMoney({ ...view, phase: "resolved", result: outcome.result });
      void refreshShift();
    } else if (outcome.status === "failed") {
      setMoney({
        ...view,
        phase: "resolved",
        error: formatCounterError(outcome.error),
        errorCode: errorCode(outcome.error),
      });
      void refreshShift();
    } else {
      setMoney({
        ...view,
        phase: "unknown",
        error: formatCounterError(outcome.error),
        errorCode: errorCode(outcome.error),
      });
    }
  }, [refreshShift, runner]);

  useEffect(() => {
    // Có chữ ký phần cứng sẵn thì gieo lại nguồn ngẫu nhiên sau khi mở lại app
    if (!isNativeKeystoreAvailable()) return;
    void sign(KEY_ALIAS, `entropy|${Date.now()}`)
      .then((s) => addEntropy(s.signatureBase64))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const rawDevice = await SecureStore.getItemAsync(SECURE_DEVICE_KEY);
        if (rawDevice && active) setDevice(JSON.parse(rawDevice) as CounterDeviceMeta);
      } catch {
        // thiếu tên máy trên màn đăng nhập thì thôi
      }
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
      addEntropy(sig.signatureBase64);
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
      await SecureStore.setItemAsync(SECURE_DEVICE_KEY, JSON.stringify(meta.device));
      setSession(meta.user);
      setDevice(meta.device);
      setDeviceState(null);
      setNotice(null);
      await refreshShift();
    },
    [persistTokens, refreshShift],
  );

  const saveDeviceMeta = useCallback(async (next: CounterDeviceMeta) => {
    setDevice(next);
    try {
      await SecureStore.setItemAsync(SECURE_DEVICE_KEY, JSON.stringify(next));
    } catch {
      // vẫn giữ trong bộ nhớ cho phiên hiện tại
    }
  }, []);

  const signOut = useCallback(async () => {
    if (runner.current() || (userId && (await pendingStore.load(userId)))) {
      setNotice("Còn giao dịch chưa rõ kết quả, chưa đăng xuất được.");
      return false;
    }
    try {
      if (tokensRef.current) await api.logout("counter");
    } catch {
      // ignore network error on logout; clear local credentials anyway
    }
    await clearSessionState();
    return true;
  }, [api, clearSessionState, runner, userId]);

  const resetCustomerFlow = useCallback(() => {
    setSelectedReason(null);
    setActiveCustomer(null);
    setActiveCardUid(null);
    setActiveOtp(null);
  }, []);

  const acknowledgeMoney = useCallback(() => {
    setMoney(null);
    resetCustomerFlow();
  }, [resetCustomerFlow]);

  const value: CounterContextValue = {
    api,
    mode: API_MODE,
    hydrated,
    online,
    checkConnection,
    session,
    device,
    saveDeviceMeta,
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
    activeOtp,
    setActiveOtp,
    resetCustomerFlow,
    assignment,
    money,
    runMoney,
    retryMoney,
    acknowledgeMoney,
  };

  return <CounterContext.Provider value={value}>{children}</CounterContext.Provider>;
}

export function useCounterApi() {
  const ctx = useContext(CounterContext);
  if (!ctx) throw new Error("useCounterApi phải nằm trong CounterApiProvider");
  return ctx;
}
