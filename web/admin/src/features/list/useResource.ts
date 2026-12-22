import { useCallback, useEffect, useRef, useState } from "react";

/** Tải một bản ghi; tải lại sau thao tác thì giữ nguyên màn, kết quả cũ về muộn bị bỏ. */
export function useResource<T>(fetcher: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const turn = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setError(null);
    try {
      const res = await fetcher();
      if (mine === turn.current) setData(res);
    } catch (err) {
      if (mine === turn.current) setError(err);
    } finally {
      if (mine === turn.current) setLoading(false);
    }
  }, [fetcher]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, loading, reload };
}
