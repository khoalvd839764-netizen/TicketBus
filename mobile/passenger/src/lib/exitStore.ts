import { sign } from "@ticketbus/tb-keystore";
import type { ExitConfirmRequest } from "@ticketbus/api-client";
import { ExitSignError, signExitPayload, type ExitParams, type PendingExit } from "../logic/exit";
import { readFile, writeFile } from "./fileStore";

/** Yêu cầu xuống xe chưa có kết luận, theo tài khoản. */
const name = (userId: string) => `exit_pending_${userId}`;

let tail: Promise<unknown> = Promise.resolve();
/** Đọc-sửa-ghi xếp hàng để hai nơi không ghi đè nhau. */
function update(userId: string, change: (list: PendingExit[]) => PendingExit[]): Promise<void> {
  const next = tail.then(async () => writeFile(name(userId), change(await loadPending(userId))));
  tail = next.catch(() => undefined);
  return next;
}

export async function loadPending(userId: string): Promise<PendingExit[]> {
  return (await readFile<PendingExit[]>(name(userId)))?.data ?? [];
}

export const savePending = (userId: string, item: PendingExit) =>
  update(userId, (list) => [...list.filter((p) => p.payload.exit_id !== item.payload.exit_id), item]);

export const dropPending = (userId: string, exitId: string) =>
  update(userId, (list) => list.filter((p) => p.payload.exit_id !== exitId));

/** Màn xuống xe đang chạy một lượt thì bộ gửi nền không đụng vào lượt đó. */
export const busyExits = new Set<string>();

/** Ký yêu cầu xuống xe bằng khóa thiết bị của tài khoản (cùng khóa với mã QR). */
export async function signExit(userId: string, payload: ExitConfirmRequest): Promise<ExitConfirmRequest> {
  try {
    return await signExitPayload({ sign }, `tb_pax_${userId}`, payload);
  } catch (err) {
    throw new ExitSignError(err);
  }
}

/** Tham số server gửi lần gần nhất, dùng khi không có chuyến đang đi. */
export const saveParams = (userId: string, params: ExitParams) => writeFile(`exit_params_${userId}`, params);
export const loadParams = async (userId: string) => (await readFile<ExitParams>(`exit_params_${userId}`))?.data ?? null;
