/** Máy đã thu hồi (hoặc chưa đăng nhập) còn lượt chờ: xin token bằng khóa máy rồi gửi nốt. */
import { ApiError, type SignedEvent, type SyncResponse } from "@ticketbus/api-client";
import type { EventChain } from "./chain";

export type DrainResult = "done" | "not-revoked" | "failed";

export interface DrainDeps {
  chain: EventChain;
  requestToken: () => Promise<{ sync_token: string }>;
  send: (events: SignedEvent[], token: string) => Promise<SyncResponse>;
  /** Đã được cấp token, bắt đầu gửi. */
  onSending?: () => void;
}

const status = (err: unknown) => (err instanceof ApiError ? err.problem.status : null);

export async function drainQueue(deps: DrainDeps): Promise<DrainResult> {
  let sentSinceToken = true;
  while (deps.chain.pendingAll()) {
    let token: string;
    try {
      token = (await deps.requestToken()).sync_token;
    } catch (err) {
      return err instanceof ApiError && err.problem.code === "DEVICE_PROOF_INVALID" ? "not-revoked" : "failed";
    }
    deps.onSending?.();
    const res = await deps.chain.flushAll((events) => deps.send(events, token));
    if (res.ok) break;
    // Token hết hạn thì xin lại; token mới mà vẫn 401 thì dừng.
    if (status(res.error) !== 401 || !(res.sent || sentSinceToken)) return "failed";
    sentSinceToken = res.sent > 0;
  }
  return "done";
}

/** Giãn cách tăng dần: 15 giây, gấp đôi, tối đa 30 phút. */
export const retryDelayMs = (attempt: number) => Math.min(30 * 60_000, 15_000 * 2 ** Math.min(attempt, 10));
