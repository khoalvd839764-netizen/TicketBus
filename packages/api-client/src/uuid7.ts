import { sha256, utf8Bytes } from "./sha256";

export type RandomBytes = (n: number) => Uint8Array;

/** Bộ sinh byte từ một hạt giống đủ ngẫu nhiên: SHA-256(hạt giống, bộ đếm). */
export function createRandom(seed: string): RandomBytes {
  let counter = 0;
  return (n) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i += 32) {
      counter += 1;
      out.set(sha256(utf8Bytes(`${seed}|${counter}`)).subarray(0, Math.min(32, n - i)), i);
    }
    return out;
  };
}

/** UUIDv7: 48 bit mili giây, còn lại ngẫu nhiên. */
export function uuid7(random: RandomBytes, now: number = Date.now()): string {
  const b = random(16);
  let t = now;
  for (let i = 5; i >= 0; i -= 1) {
    b[i] = t % 256;
    t = Math.floor(t / 256);
  }
  b[6] = 0x70 | (b[6] & 0x0f);
  b[8] = 0x80 | (b[8] & 0x3f);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
