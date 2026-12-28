import {
  base64ToBytesQr,
  buildQrBodyToSign,
  bytesToBase64Qr,
  createRandom,
  derSignatureToRs64,
  encodeDynamicQr,
  type RandomBytes,
} from "@ticketbus/api-client";

export interface QrSigner {
  sign(alias: string, payload: string): Promise<{ signatureBase64: string }>;
}

/**
 * Nguồn byte dự phòng khi Hermes không có `crypto.getRandomValues`.
 * Hạt giống lấy từ chữ ký ECDSA của Android Keystore (mỗi lần ký dùng số ngẫu nhiên phần cứng),
 * băm SHA-256 qua `createRandom` của `@ticketbus/api-client` (cùng cách `mobile/pos` và `mobile/counter`).
 */
let seeded: RandomBytes | null = null;

function hasNativeCryptoRandom(): boolean {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
  return typeof cryptoObj?.getRandomValues === "function";
}

export function addQrEntropy(entropy: string): void {
  const prev = seeded ? bytesToBase64Qr(seeded(16)) : "";
  seeded = createRandom(`${prev}|${entropy}|${Date.now()}|${Math.random()}|${Math.random()}`);
}

/** Sinh nonce 8 byte: ưu tiên `crypto.getRandomValues`, nếu không có thì dùng PRNG đã nạp entropy từ Keystore. */
export function randomNonce8(): Uint8Array {
  const out = new Uint8Array(8);
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
  if (typeof cryptoObj?.getRandomValues === "function") {
    return cryptoObj.getRandomValues(out);
  }
  if (!seeded) addQrEntropy("chua-co-chu-ky");
  return (seeded as RandomBytes)(8);
}

/**
 * Tạo mã QR động thật (TB1: + Base45 + CBOR), ký ECDSA P-256 bằng Android Keystore.
 * Chạy hoàn toàn khi điện thoại mất mạng.
 */
export async function generateSignedQr(
  signer: QrSigner,
  keyAlias: string,
  certificateBase64: string,
  atMs: number,
  nonceBytes?: Uint8Array,
): Promise<string> {
  let nonce = nonceBytes;
  if (!nonce) {
    if (!hasNativeCryptoRandom() && !seeded) {
      const seedSig = await signer.sign(keyAlias, `tb-qr-seed:${atMs}`);
      addQrEntropy(seedSig.signatureBase64);
    }
    nonce = randomNonce8();
  }
  const certBytes = base64ToBytesQr(certificateBase64);
  const tsSec = Math.floor(atMs / 1000);
  const bodyBytes = buildQrBodyToSign(certBytes, tsSec, nonce);
  const bodyB64 = bytesToBase64Qr(bodyBytes);
  const sig = await signer.sign(keyAlias, bodyB64);
  addQrEntropy(sig.signatureBase64);
  const rs64 = derSignatureToRs64(base64ToBytesQr(sig.signatureBase64));
  return encodeDynamicQr(certBytes, tsSec, nonce, rs64);
}

/** Số giây còn lại của mã; 0 nghĩa là phải đổi (kể cả khi đồng hồ bị chỉnh lùi). */
export function qrSecondsLeft(madeAt: number, refreshSec: number, now: number): number {
  const age = now - madeAt;
  if (age < 0 || age >= refreshSec * 1000) return 0;
  return Math.ceil((refreshSec * 1000 - age) / 1000);
}

/** Server từ chối mã lệch quá 90 giây, nên đồng hồ lệch cỡ đó phải nhắc. */
export const clockIsOff = (serverTime: string, now: number) => Math.abs(Date.parse(serverTime) - now) > 90_000;
