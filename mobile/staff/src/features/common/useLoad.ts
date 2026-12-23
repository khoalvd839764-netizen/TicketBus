import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { formatStaffError } from "../../lib/staffLogic";

/** Tải dữ liệu mỗi lần màn được mở lại; bỏ kết quả đến muộn. `load` phải ổn định (useCallback). */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const run = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await load();
      if (run === latest.current) setData(res);
    } catch (err) {
      if (run === latest.current) setError(formatStaffError(err));
    } finally {
      if (run === latest.current) setLoading(false);
    }
  }, [load]);

  // Đổi tham số (tháng) thì không hiện số của tham số cũ
  useEffect(() => setData(null), [load]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, setData, error, loading, reload };
}
