export interface ResourceState<T> {
  /** Hàm tải đã sinh ra dữ liệu này. */
  source: unknown;
  data: T | null;
  error: unknown;
  loading: boolean;
}

export const loadingResource = <T>(source: unknown): ResourceState<T> => ({
  source,
  data: null,
  error: null,
  loading: true,
});

/** Đổi bộ lọc (đổi hàm tải) thì không bao giờ trả dữ liệu hay lỗi của bộ lọc trước. */
export function viewResource<T>(state: ResourceState<T>, source: unknown): ResourceState<T> {
  return state.source === source ? state : loadingResource<T>(source);
}
