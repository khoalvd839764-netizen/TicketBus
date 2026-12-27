import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { DashboardAttention } from "@ticketbus/api-client";
import { useAuth } from "../auth/AuthContext";

const POLL_MS = 30_000;

export interface AttentionContextValue {
  data: DashboardAttention | null;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
}

const EMPTY_VALUE: AttentionContextValue = {
  data: null,
  error: null,
  loading: false,
  reload: async () => {},
};

const AttentionContext = createContext<AttentionContextValue>(EMPTY_VALUE);

/** Nguồn chung cho số việc cần xử lý của Admin: hỏi lại 30 giây, tạm ngừng khi tab ẩn. */
export function AttentionProvider({ children }: { children: React.ReactNode }) {
  const { api, primaryRole, sessionConfirmed } = useAuth();
  const enabled = primaryRole === "ADMIN" && sessionConfirmed;
  const [data, setData] = useState<DashboardAttention | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const seq = ++seqRef.current;
    setLoading(true);
    try {
      const next = await api.getDashboardAttention();
      if (!mountedRef.current || seq !== seqRef.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== seqRef.current) return;
      setError(err);
    } finally {
      if (mountedRef.current && seq === seqRef.current) setLoading(false);
    }
  }, [api, enabled]);

  useEffect(() => {
    if (!enabled) {
      seqRef.current += 1;
      setData(null);
      setError(null);
      setLoading(false);
      return;
    }

    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      stop();
      if (document.hidden) return;
      timer = setInterval(() => {
        if (!document.hidden) void reload();
      }, POLL_MS);
    };

    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        void reload();
        start();
      }
    };

    if (!document.hidden) {
      void reload();
      start();
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, reload]);

  const value: AttentionContextValue = { data, error, loading, reload };
  return <AttentionContext.Provider value={value}>{children}</AttentionContext.Provider>;
}

export function useAttention(): AttentionContextValue {
  return useContext(AttentionContext);
}
