import { createRandom, type RandomBytes } from "@ticketbus/api-client";

/**
 * Nguồn byte cho Idempotency-Key. Hermes thường không có crypto.getRandomValues; khi đó băm SHA-256
 * từ hạt giống có chữ ký ECDSA của Android Keystore (mỗi lần ký dùng số ngẫu nhiên phần cứng),
 * cộng giờ và Math.random. Khóa này chỉ cần không trùng, không phải bí mật.
 */
let seeded: RandomBytes | null = null;

export function addEntropy(entropy: string): void {
  seeded = createRandom(`${entropy}|${Date.now()}|${Math.random()}|${Math.random()}`);
}

export const randomBytes: RandomBytes = (n) => {
  const native = globalThis.crypto;
  if (native && typeof native.getRandomValues === "function") {
    const out = new Uint8Array(n);
    native.getRandomValues(out);
    return out;
  }
  if (!seeded) addEntropy("chua-co-chu-ky");
  return (seeded as RandomBytes)(n);
};
