import { useCallback, useEffect, useRef, useState } from "react";
import { loadingResource, viewResource, type ResourceState } from "./resourceState";

/** Tải một bản ghi; tải lại sau thao tác thì giữ nguyên màn, kết quả cũ về muộn bị bỏ. */
export function useResource<T>(fetcher: () => Promise<T>) {
  const [state, setState] = useState<ResourceState<T>>(() => loadingResource<T>(fetcher));
  const turn = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++turn.current;
    setState((s) => ({ ...viewResource(s, fetcher), error: null }));
    try {
      const data = await fetcher();
      if (mine === turn.current) setState({ source: fetcher, data, error: null, loading: false });
    } catch (error) {
      if (mine === turn.current)
        setState((s) => ({ ...viewResource(s, fetcher), error, loading: false }));
    }
  }, [fetcher]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const { data, error, loading } = viewResource(state, fetcher);
  return { data, error, loading, reload };
}
