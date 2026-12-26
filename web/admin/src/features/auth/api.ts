import {
  ApiError,
  createApiClient,
  type ApiClientConfig,
  type AuthTokens,
} from "@ticketbus/api-client";

export interface TokenStore {
  current: (AuthTokens & { session_id?: string }) | null;
}

/** Các tab dùng chung cookie: làm mới lần lượt, nếu không tab sau gửi token đã bị đổi. */
const lockedFetch: typeof fetch = async (input, init) => {
  const call = () => globalThis.fetch(input, init);
  return String(input).endsWith("/admin/auth/refresh") && globalThis.navigator?.locks
    ? navigator.locks.request("tb-admin-refresh", call)
    : call();
};

/**
 * Client API của Web Admin, tạo MỘT lần cho cả vòng đời ứng dụng:
 * tạo lại sẽ mất khử trùng refresh và (khi giả lập) mất toàn bộ dữ liệu.
 * Vì vậy callback đổi theo màn hình được đọc qua ref.
 */
export function createAdminApi(
  env: Pick<ApiClientConfig, "mode" | "baseUrl">,
  tokens: TokenStore,
  onSessionInvalid: { current: () => void },
) {
  return createApiClient({
    ...env,
    client: "admin",
    getTokens: () => tokens.current,
    fetchImpl: lockedFetch,
    onTokensUpdated: (next) => {
      const before = tokens.current?.session_id;
      if (before && before !== next.session.session_id) {
        // Tab khác vừa đăng nhập tài khoản khác: không chạy tiếp bằng quyền của người đó
        throw new ApiError({
          type: "about:blank",
          title: "Phiên đã thay đổi",
          status: 401,
          detail: "Trình duyệt này vừa đăng nhập tài khoản khác. Vui lòng đăng nhập lại.",
          code: "SESSION_REPLACED",
        });
      }
      tokens.current = {
        access_token: next.access_token,
        refresh_token: next.refresh_token,
        session_id: next.session.session_id,
      };
    },
    onSessionInvalid: () => {
      tokens.current = null;
      onSessionInvalid.current();
    },
  });
}

export type AdminApi = ReturnType<typeof createAdminApi>;

/** Một file APK trong thư mục `downloads/` của máy chủ. */
export interface AppBuild {
  id: string;
  file: string;
  version: string;
  size: number;
}

/** Danh sách APK đang có. File tĩnh, không qua API; chưa đưa app nào lên thì trả rỗng. */
export async function fetchAppDownloads(): Promise<AppBuild[]> {
  const res = await fetch("/downloads/apps.json", { cache: "no-store" });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data: unknown = await res.json();
  return Array.isArray(data) ? (data as AppBuild[]) : [];
}
