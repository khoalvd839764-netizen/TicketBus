import * as SecureStore from "expo-secure-store";
import type { AuthTokens, PosDevice, SessionInfo } from "@ticketbus/api-client";
import { readJson, writeJson, delLong, type KV } from "./kv";

export const kv: KV = {
  get: (k) => SecureStore.getItemAsync(k),
  set: (k, v) => SecureStore.setItemAsync(k, v),
  del: (k) => SecureStore.deleteItemAsync(k),
};

/** Phiên và khóa của người: xóa khi đăng xuất. Chuỗi sự kiện, hàng đợi, sổ ca nằm trong SQLite, giữ lại. */
export interface PosAuth {
  tokens: AuthTokens;
  session: SessionInfo;
  hmacKey: string;
  cccdHashKey: string;
}

const KEY_AUTH = "tb_pos_auth";
const KEY_DEVICE = "tb_pos_device";

export const saveAuth = (auth: PosAuth) => writeJson(kv, KEY_AUTH, auth);
export const loadAuth = () => readJson<PosAuth>(kv, KEY_AUTH);
export const clearAuth = () => delLong(kv, KEY_AUTH);

/** Tên máy và đơn vị để hiện ở màn đăng nhập, không kèm chứng chỉ. */
export type DeviceLabel = Pick<PosDevice, "id" | "name" | "company_name">;
export const saveDevice = (d: PosDevice) => writeJson(kv, KEY_DEVICE, { id: d.id, name: d.name, company_name: d.company_name });
export const loadDevice = () => readJson<DeviceLabel>(kv, KEY_DEVICE);

/** Khóa HMAC của máy, giữ lại sau đăng xuất để còn ký được lượt bù khi gửi nốt hàng đợi. */
export const saveChainKey = (key: string) => writeJson(kv, "tb_pos_hmac", key);
export const loadChainKey = () => readJson<string>(kv, "tb_pos_hmac");

/** Số biên lai tăng dần trên máy, không đặt lại, nên mở lại app không trùng. */
export async function nextReceiptNumber(): Promise<number> {
  const n = ((await readJson<number>(kv, "tb_pos_receipt")) ?? 0) + 1;
  await writeJson(kv, "tb_pos_receipt", n);
  return n;
}
