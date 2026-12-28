import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import type { Page, PageQuery } from "@ticketbus/api-client";
import { mergePage } from "../../logic/paging";
import { formatApiError } from "../../lib/api";
import { readFile, writeFile } from "../../lib/fileStore";

const PAGE_SIZE = 20;

export interface CursorList<T> {
  items: T[];
  error: { message: string; isOffline: boolean } | null;
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  /** Đang hiện bản đã lưu (mất mạng): lúc tải bản đó. */
  savedAt: number | null;
  refresh: () => void;
  retry: () => void;
  loadMore: () => void;
}

/** Danh sách phân trang bằng next_cursor. */
export function useCursorList<T extends { id: string }>(
  fetchPage: (query: PageQuery) => Promise<Page<T>>,
  /** Tên bản lưu trang đầu để xem khi mất mạng. */
  cacheName?: string,
): CursorList<T> {
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [items, setItems] = useState<T[]>([]);
  const [error, setError] = useState<CursorList<T>["error"]>(null);
  const [state, setState] = useState<"loading" | "refreshing" | "more" | "silent" | "idle">("loading");
  const cursor = useRef<string | null>(null);
  const busy = useRef(false);
  const started = useRef(false);
  const hasItems = useRef(false);
  const prevCache = useRef(cacheName);
  const fetcher = useRef(fetchPage);
  fetcher.current = fetchPage;

  if (prevCache.current !== cacheName) {
    prevCache.current = cacheName;
    started.current = false;
    hasItems.current = false;
  }

  const load = useCallback(async (mode: "loading" | "refreshing" | "more" | "silent") => {
    if (busy.current || (mode === "more" && !cursor.current)) return;
    busy.current = true;
    setState(mode);
    if (mode !== "silent") setError(null);
    try {
      const res = await fetcher.current({ limit: PAGE_SIZE, ...(mode === "more" && cursor.current ? { cursor: cursor.current } : {}) });
      cursor.current = res.next_cursor;
      if (mode !== "more") {
        setSavedAt(null);
        if (cacheName) void writeFile(cacheName, res.items);
      }
      setError(null);
      if (mode === "more") {
        if (res.items.length > 0) hasItems.current = true;
        setItems((prev) => mergePage(prev, res.items));
      } else {
        hasItems.current = res.items.length > 0;
        setItems(res.items);
      }
    } catch (err) {
      const info = formatApiError(err);
      if (mode !== "silent") {
        setError(info);
        const saved = info.isOffline && mode === "loading" && cacheName ? await readFile<T[]>(cacheName) : null;
        if (saved) {
          hasItems.current = saved.data.length > 0;
          setItems(saved.data);
          setSavedAt(saved.at);
        }
      } else if (!hasItems.current) {
        setError(info);
      }
    } finally {
      busy.current = false;
      setState("idle");
    }
  }, [cacheName]);

  useFocusEffect(
    useCallback(() => {
      if (!started.current) {
        started.current = true;
        void load("loading");
      } else {
        void load("silent");
      }
    }, [load]),
  );

  return {
    items,
    error,
    loading: state === "loading",
    refreshing: state === "refreshing",
    loadingMore: state === "more",
    savedAt,
    refresh: useCallback(() => void load("refreshing"), [load]),
    retry: useCallback(() => void load(cursor.current ? "more" : "loading"), [load]),
    // Lỗi rồi thì chờ người dùng bấm thử lại, không tự gọi dồn khi cuộn
    loadMore: () => {
      if (!error) void load("more");
    },
  };
}
