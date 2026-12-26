import * as SecureStore from "expo-secure-store";
import type { AuthTokens, SessionInfo } from "@ticketbus/api-client";
import { deleteFile } from "./fileStore";

const KEY_TOKENS = "tb_pax_tokens";
const KEY_SESSION = "tb_pax_session";
/** Bản lưu cũ không tách theo người, chỉ còn để xóa. */
const KEY_OLD_HOME_CACHE = "tb_pax_home_cache";

// SecureStore chỉ nhận chữ, số, ".", "-", "_"
const scoped = (name: string, userId: string) => `tb_pax_${name}_${userId.replace(/[^\w.-]/g, "_")}`;

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await SecureStore.getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/** Lỗi ghi bộ nhớ đệm không được làm hỏng thao tác đang làm. */
async function writeCache(key: string, value: unknown): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, JSON.stringify(value));
  } catch {
    // bỏ qua
  }
}

export async function loadTokens(): Promise<AuthTokens | null> {
  const parsed = await readJson<AuthTokens>(KEY_TOKENS);
  return parsed?.access_token && parsed?.refresh_token ? parsed : null;
}

export async function saveTokens(tokens: AuthTokens): Promise<void> {
  await SecureStore.setItemAsync(KEY_TOKENS, JSON.stringify(tokens));
}

export const loadSession = () => readJson<SessionInfo>(KEY_SESSION);

export async function saveSession(session: SessionInfo): Promise<void> {
  await SecureStore.setItemAsync(KEY_SESSION, JSON.stringify(session));
}

/** Xóa phiên cùng mọi thứ đã lưu của người đó. */
export async function clearAll(userId: string | undefined): Promise<void> {
  const keys = [KEY_TOKENS, KEY_SESSION, KEY_OLD_HOME_CACHE];
  if (userId) keys.push(scoped("home", userId), scoped("device", userId));
  await Promise.all(keys.map((k) => SecureStore.deleteItemAsync(k).catch(() => undefined)));
  if (userId) await Promise.all(["active_trip", "exit_params", "trips", "wallet"].map((n) => deleteFile(`${n}_${userId}`)));
}

export const saveHomeCache = (userId: string, home: unknown) => writeCache(scoped("home", userId), home);
export const loadHomeCache = <T>(userId: string) => readJson<T>(scoped("home", userId));

/** Máy này đã đăng ký cho tài khoản, để mở được mã QR khi mất mạng. */
export interface DeviceRegistration {
  refreshSeconds: number;
  certificate?: string;
  /** Giờ server trừ giờ máy lúc đăng ký, để chỉnh giờ đo khi xuống xe. */
  clockOffsetMs?: number;
}

export const saveRegistration = (userId: string, reg: DeviceRegistration) => writeCache(scoped("device", userId), reg);
export const loadRegistration = (userId: string) => readJson<DeviceRegistration>(scoped("device", userId));
export async function clearRegistration(userId: string): Promise<void> {
  await SecureStore.deleteItemAsync(scoped("device", userId)).catch(() => undefined);
}
