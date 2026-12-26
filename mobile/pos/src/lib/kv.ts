/** Kho khóa - giá trị; trên máy là expo-secure-store. */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

/** secure-store chỉ nên giữ giá trị nhỏ, nên chuỗi dài được chia khúc. */
export const CHUNK = 600;

export async function setLong(kv: KV, key: string, value: string): Promise<void> {
  if (value.length <= CHUNK && !value.startsWith("#")) {
    await kv.set(key, value);
    return;
  }
  const parts = Math.ceil(value.length / CHUNK);
  for (let i = 0; i < parts; i += 1) await kv.set(`${key}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
  await kv.set(key, `#${parts}`);
}

export async function getLong(kv: KV, key: string): Promise<string | null> {
  const head = await kv.get(key);
  if (head === null || !head.startsWith("#")) return head;
  const parts: string[] = [];
  for (let i = 0; i < Number(head.slice(1)); i += 1) {
    const part = await kv.get(`${key}.${i}`);
    if (part === null) return null;
    parts.push(part);
  }
  return parts.join("");
}

export async function delLong(kv: KV, key: string): Promise<void> {
  const head = await kv.get(key);
  await kv.del(key);
  if (head?.startsWith("#")) for (let i = 0; i < Number(head.slice(1)); i += 1) await kv.del(`${key}.${i}`);
}

export async function readJson<T>(kv: KV, key: string): Promise<T | null> {
  try {
    const raw = await getLong(kv, key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export const writeJson = (kv: KV, key: string, value: unknown) => setLong(kv, key, JSON.stringify(value));

/** Xếp việc bất đồng bộ thành hàng: việc sau chỉ chạy khi việc trước xong. */
export function serial() {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(job: () => Promise<T>): Promise<T> => {
    const next = tail.then(job, job);
    tail = next.catch(() => undefined);
    return next;
  };
}
