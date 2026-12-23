export interface PageResult<T> {
  items: T[];
  next_cursor: string | null;
}

export interface ListState<T, R extends PageResult<T> = PageResult<T>> {
  items: T[];
  /** Trang mới nhất, giữ các trường kèm theo (vd `counts`). */
  last: R | null;
  nextCursor: string | null;
  loading: boolean;
  loadingMore: boolean;
  error: unknown;
  /** Hàm tải đã sinh ra danh sách này. */
  source?: unknown;
}

export const emptyList = <T, R extends PageResult<T>>(): ListState<T, R> => ({
  items: [],
  last: null,
  nextCursor: null,
  loading: true,
  loadingMore: false,
  error: null,
});

/**
 * Tải danh sách phân trang theo `next_cursor`.
 * Mỗi lần `reload` mở một lượt mới; kết quả của lượt cũ về muộn bị bỏ.
 */
export function createPagedList<T, R extends PageResult<T>>(
  onChange: (state: ListState<T, R>) => void,
) {
  let state = emptyList<T, R>();
  let turn = 0;
  let fetchPage: ((cursor: string | undefined) => Promise<R>) | null = null;
  const set = (patch: Partial<ListState<T, R>>) => {
    state = { ...state, ...patch };
    onChange(state);
  };

  async function reload(next?: (cursor: string | undefined) => Promise<R>) {
    if (next) fetchPage = next;
    if (!fetchPage) return;
    const mine = ++turn;
    // Bộ lọc mới: bỏ dòng cũ ngay để không vẽ dữ liệu cũ bằng cột mới.
    const fresh = state.source !== fetchPage ? { items: [] as T[], nextCursor: null } : {};
    set({ ...fresh, source: fetchPage, loading: true, loadingMore: false, error: null });
    try {
      const res = await fetchPage(undefined);
      if (mine === turn)
        set({ items: res.items, last: res, nextCursor: res.next_cursor, loading: false });
    } catch (error) {
      if (mine === turn) set({ items: [], last: null, nextCursor: null, loading: false, error });
    }
  }

  async function loadMore() {
    if (!fetchPage || state.loading || state.loadingMore || !state.nextCursor) return;
    const mine = turn;
    set({ loadingMore: true, error: null });
    try {
      const res = await fetchPage(state.nextCursor);
      if (mine === turn) {
        set({
          items: [...state.items, ...res.items],
          last: res,
          nextCursor: res.next_cursor,
          loadingMore: false,
        });
      }
    } catch (error) {
      // Giữ phần đã tải, người dùng bấm lại được.
      if (mine === turn) set({ loadingMore: false, error });
    }
  }

  return { reload, loadMore };
}

/** Chỉ gọi `fn` sau khi ngừng gõ `ms`; trả hàm hủy. */
export function debounce(fn: () => void, ms: number): () => void {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
}

/** Lật trang đến khi thấy dòng khớp hoặc hết danh sách. */
export async function findInPages<T>(
  fetchPage: (cursor: string | undefined) => Promise<PageResult<T>>,
  match: (item: T) => boolean,
): Promise<T | null> {
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    const found = page.items.find(match);
    if (found !== undefined) return found;
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return null;
}

export async function fetchAllPages<T>(
  fetchPage: (cursor: string | undefined) => Promise<PageResult<T>>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return all;
}
