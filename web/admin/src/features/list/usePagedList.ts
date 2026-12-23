import { useCallback, useEffect, useState } from "react";
import { createPagedList, debounce, emptyList, type ListState, type PageResult } from "./pagedList";

export const PAGE_SIZE = 50;
const SEARCH_DELAY_MS = 300;

/** `fetchPage` đổi (bộ lọc đổi) thì tải lại từ trang đầu. */
export function usePagedList<T, R extends PageResult<T> = PageResult<T>>(
  fetchPage: (cursor: string | undefined) => Promise<R & PageResult<T>>,
) {
  const [state, setState] = useState<ListState<T, R>>(() => emptyList<T, R>());
  const [list] = useState(() => createPagedList<T, R>(setState));

  useEffect(() => {
    void list.reload(fetchPage);
  }, [list, fetchPage]);

  const reload = useCallback(() => list.reload(), [list]);
  // Ngay ở lần vẽ đổi bộ lọc (trước effect) cũng không trả dòng của bộ lọc trước.
  const view =
    state.source === fetchPage
      ? state
      : { ...state, items: [] as T[], nextCursor: null, error: null, loading: true };
  return { ...view, reload, loadMore: list.loadMore };
}

export function useDebounced<T>(value: T, ms = SEARCH_DELAY_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => debounce(() => setSettled(value), ms), [value, ms]);
  return settled;
}
