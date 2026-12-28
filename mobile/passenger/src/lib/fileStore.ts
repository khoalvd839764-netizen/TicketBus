import * as FileSystem from "expo-file-system";

/** Tệp JSON trong thư mục riêng của ứng dụng, cho dữ liệu lớn hơn mức secure-store nên giữ. */
export interface Stored<T> {
  at: number;
  data: T;
}

const fileOf = (name: string) => `${FileSystem.documentDirectory}tb_${name.replace(/[^\w.-]/g, "_")}.json`;

export async function readFile<T>(name: string): Promise<Stored<T> | null> {
  try {
    return JSON.parse(await FileSystem.readAsStringAsync(fileOf(name))) as Stored<T>;
  } catch {
    return null;
  }
}

/** Ghi hỏng không được làm hỏng thao tác đang làm. */
export async function writeFile(name: string, data: unknown): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(fileOf(name), JSON.stringify({ at: Date.now(), data }));
  } catch {
    // bỏ qua
  }
}

export async function deleteFile(name: string): Promise<void> {
  await FileSystem.deleteAsync(fileOf(name), { idempotent: true }).catch(() => undefined);
}

export interface Loaded<T> {
  data: T;
  /** Lúc tải bản đang hiện; `stale` = bản lưu vì lần tải này hỏng do mạng. */
  at: number;
  stale: boolean;
}

/** Tải mới rồi lưu; mất mạng hoặc máy chủ lỗi thì trả bản đã lưu (nếu có). */
export async function withCache<T>(name: string, fetch: () => Promise<T>): Promise<Loaded<T>> {
  try {
    const data = await fetch();
    void writeFile(name, data);
    return { data, at: Date.now(), stale: false };
  } catch (err) {
    const status = (err as { problem?: { status?: number } }).problem?.status ?? 0;
    const saved = status === 0 || status >= 500 ? await readFile<T>(name) : null;
    if (!saved) throw err;
    return { data: saved.data, at: saved.at, stale: true };
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Dùng bản lưu nếu chưa quá 24 giờ (và `at` không ở tương lai); ngược lại tải mới qua withCache. */
export async function withDailyCache<T>(name: string, fetch: () => Promise<T>): Promise<Loaded<T>> {
  const saved = await readFile<T>(name);
  if (saved && typeof saved.at === "number") {
    const age = Date.now() - saved.at;
    if (age >= 0 && age <= DAY_MS) {
      return { data: saved.data, at: saved.at, stale: false };
    }
  }
  return withCache(name, fetch);
}
