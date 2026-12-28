import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useFocusEffect } from "expo-router";
import { formatStaffError } from "../../lib/staffLogic";

/** Tải dữ liệu mỗi lần màn được mở lại; giữ dữ liệu cũ và tải ngầm khi quay lại. `load` phải ổn định (useCallback). */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);
  const hasDataRef = useRef(false);

  const setDataTracked = useCallback<Dispatch<SetStateAction<T | null>>>((value) => {
    setData((prev) => {
      const next = typeof value === "function" ? (value as (p: T | null) => T | null)(prev) : value;
      hasDataRef.current = next !== null;
      return next;
    });
  }, []);

  const reload = useCallback(async (options?: { silent?: boolean }) => {
    const run = ++latest.current;
    const silent = options?.silent ?? false;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await load();
      if (run === latest.current) {
        hasDataRef.current = true;
        setData(res);
        setError(null);
      }
    } catch (err) {
      if (run === latest.current && !silent) setError(formatStaffError(err));
    } finally {
      if (run === latest.current && !silent) setLoading(false);
    }
  }, [load]);

  // Đổi tham số (tháng) thì không hiện số của tham số cũ
  useEffect(() => {
    hasDataRef.current = false;
    setData(null);
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void reload({ silent: hasDataRef.current });
    }, [reload]),
  );

  return { data, setData: setDataTracked, error, loading, reload };
}
