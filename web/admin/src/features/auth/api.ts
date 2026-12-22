import { createApiClient, type ApiClientConfig, type AuthTokens } from "@ticketbus/api-client";

export interface TokenStore {
  current: AuthTokens | null;
}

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
    onTokensUpdated: (next) => {
      tokens.current = { access_token: next.access_token, refresh_token: next.refresh_token };
    },
    onSessionInvalid: () => {
      tokens.current = null;
      onSessionInvalid.current();
    },
  });
}

export type AdminApi = ReturnType<typeof createAdminApi>;
