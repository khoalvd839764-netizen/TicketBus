import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { CenterAttention, CompanyAttention, DashboardAttention } from "@ticketbus/api-client";
import { useAuth } from "../auth/AuthContext";

const POLL_MS = 30_000;

export interface AttentionContextValue {
  data: DashboardAttention | null;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  companyData: CompanyAttention | null;
  companyError: unknown;
  companyLoading: boolean;
  reloadCompany: () => Promise<void>;
  centerData: CenterAttention | null;
  centerError: unknown;
  centerLoading: boolean;
  reloadCenter: () => Promise<void>;
}

const EMPTY_VALUE: AttentionContextValue = {
  data: null,
  error: null,
  loading: false,
  reload: async () => {},
  companyData: null,
  companyError: null,
  companyLoading: false,
  reloadCompany: async () => {},
  centerData: null,
  centerError: null,
  centerLoading: false,
  reloadCenter: async () => {},
};

const AttentionContext = createContext<AttentionContextValue>(EMPTY_VALUE);

/** Nguồn chung cho số việc cần xử lý (Admin, Quản lý đơn vị, Quản lý Trung tâm): hỏi lại 30 giây, tạm ngừng khi tab ẩn. */
export function AttentionProvider({ children }: { children: React.ReactNode }) {
  const { api, primaryRole, sessionConfirmed } = useAuth();
  const adminEnabled = primaryRole === "ADMIN" && sessionConfirmed;
  const companyEnabled = primaryRole === "MANAGER_COMPANY" && sessionConfirmed;
  const centerEnabled = primaryRole === "MANAGER_CENTER" && sessionConfirmed;

  const [data, setData] = useState<DashboardAttention | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);

  const [companyData, setCompanyData] = useState<CompanyAttention | null>(null);
  const [companyError, setCompanyError] = useState<unknown>(null);
  const [companyLoading, setCompanyLoading] = useState(false);

  const [centerData, setCenterData] = useState<CenterAttention | null>(null);
  const [centerError, setCenterError] = useState<unknown>(null);
  const [centerLoading, setCenterLoading] = useState(false);

  const seqRef = useRef(0);
  const companySeqRef = useRef(0);
  const centerSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!adminEnabled) return;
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
  }, [api, adminEnabled]);

  const reloadCompany = useCallback(async () => {
    if (!companyEnabled) return;
    const seq = ++companySeqRef.current;
    setCompanyLoading(true);
    try {
      const next = await api.getCompanyAttention();
      if (!mountedRef.current || seq !== companySeqRef.current) return;
      setCompanyData(next);
      setCompanyError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== companySeqRef.current) return;
      setCompanyError(err);
    } finally {
      if (mountedRef.current && seq === companySeqRef.current) setCompanyLoading(false);
    }
  }, [api, companyEnabled]);

  const reloadCenter = useCallback(async () => {
    if (!centerEnabled) return;
    const seq = ++centerSeqRef.current;
    setCenterLoading(true);
    try {
      const next = await api.getCenterAttention();
      if (!mountedRef.current || seq !== centerSeqRef.current) return;
      setCenterData(next);
      setCenterError(null);
    } catch (err) {
      if (!mountedRef.current || seq !== centerSeqRef.current) return;
      setCenterError(err);
    } finally {
      if (mountedRef.current && seq === centerSeqRef.current) setCenterLoading(false);
    }
  }, [api, centerEnabled]);

  useEffect(() => {
    if (!adminEnabled) {
      seqRef.current += 1;
      setData(null);
      setError(null);
      setLoading(false);
    }
    if (!companyEnabled) {
      companySeqRef.current += 1;
      setCompanyData(null);
      setCompanyError(null);
      setCompanyLoading(false);
    }
    if (!centerEnabled) {
      centerSeqRef.current += 1;
      setCenterData(null);
      setCenterError(null);
      setCenterLoading(false);
    }
    if (!adminEnabled && !companyEnabled && !centerEnabled) return;

    const trigger = () => {
      if (adminEnabled) void reload();
      if (companyEnabled) void reloadCompany();
      if (centerEnabled) void reloadCenter();
    };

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
        if (!document.hidden) trigger();
      }, POLL_MS);
    };

    const onVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        trigger();
        start();
      }
    };

    if (!document.hidden) {
      trigger();
      start();
    }
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [adminEnabled, companyEnabled, centerEnabled, reload, reloadCompany, reloadCenter]);

  const value: AttentionContextValue = {
    data,
    error,
    loading,
    reload,
    companyData,
    companyError,
    companyLoading,
    reloadCompany,
    centerData,
    centerError,
    centerLoading,
    reloadCenter,
  };
  return <AttentionContext.Provider value={value}>{children}</AttentionContext.Provider>;
}

export function useAttention(): AttentionContextValue {
  return useContext(AttentionContext);
}
