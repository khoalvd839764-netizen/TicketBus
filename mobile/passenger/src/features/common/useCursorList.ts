import { useCallback, useEffect, useRef, useState } from "react";
import type { Page, PageQuery } from "@ticketbus/api-client";
import { mergePage } from "../../logic/paging";
import { formatApiError } from "../../lib/api";

const PAGE_SIZE = 20;

export interface CursorList<T> {
  items: T[];
  error: { message: string; isOffline: boolean } | null;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  refresh: () => void;
  retry: () => void;
  loadMore: () => void;
}

/** Danh sách phân trang bằng next_cursor. */
export function useCursorList<T extends { id: string }>(fetchPage: (query: PageQuery) => Promise<Page<T>>): CursorList<T> {
  const [items, setItems] = useState<T[]>([]);
  const [error, setError] = useState<CursorList<T>["error"]>(null);
  const [state, setState] = useState<"loading" | "refreshing" | "more" | "idle">("loading");
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);
  const fetcher = useRef(fetchPage);
  fetcher.current = fetchPage;

  const load = useCallback(async (mode: "loading" | "refreshing" | "more") => {
    if (busy.current || (mode === "more" && !cursor.current)) return;
    busy.current = true;
    setState(mode);
    setError(null);
    try {
      const res = await fetcher.current({ limit: PAGE_SIZE, ...(mode === "more" && cursor.current ? { cursor: cursor.current } : {}) });
      cursor.current = res.next_cursor;
      setItems((prev) => (mode === "more" ? mergePage(prev, res.items) : res.items));
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      busy.current = false;
      setState("idle");
    }
  }, []);

  useEffect(() => {
    void load("loading");
  }, [load]);

  return {
    items,
    error,
    loading: state === "loading",
    refreshing: state === "refreshing",
    loadingMore: state === "more",
    refresh: useCallback(() => void load("refreshing"), [load]),
    retry: useCallback(() => void load(cursor.current ? "more" : "loading"), [load]),
    // Lỗi rồi thì chờ người dùng bấm thử lại, không tự gọi dồn khi cuộn
    loadMore: () => {
      if (!error) void load("more");
    },
  };
}
