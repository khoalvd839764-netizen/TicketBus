import {
  base64ToBytesQr,
  buildQrBodyToSign,
  bytesToBase64Qr,
  derSignatureToRs64,
  encodeDynamicQr,
} from "@ticketbus/api-client";

export interface QrSigner {
  sign(alias: string, payload: string): Promise<{ signatureBase64: string }>;
}

/** Sinh nonce 8 byte ngẫu nhiên (không cần native module). */
function randomNonce8(): Uint8Array {
  const out = new Uint8Array(8);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Math.floor(Math.random() * 256);
  }
  return out;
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
  nonceBytes: Uint8Array = randomNonce8(),
): Promise<string> {
  const certBytes = base64ToBytesQr(certificateBase64);
  const tsSec = Math.floor(atMs / 1000);
  const bodyBytes = buildQrBodyToSign(certBytes, tsSec, nonceBytes);
  const bodyB64 = bytesToBase64Qr(bodyBytes);
  const sig = await signer.sign(keyAlias, bodyB64);
  const rs64 = derSignatureToRs64(base64ToBytesQr(sig.signatureBase64));
  return encodeDynamicQr(certBytes, tsSec, nonceBytes, rs64);
}

/** Số giây còn lại của mã; 0 nghĩa là phải đổi (kể cả khi đồng hồ bị chỉnh lùi). */
export function qrSecondsLeft(madeAt: number, refreshSec: number, now: number): number {
  const age = now - madeAt;
  if (age < 0 || age >= refreshSec * 1000) return 0;
  return Math.ceil((refreshSec * 1000 - age) / 1000);
}

/** Server từ chối mã lệch quá 90 giây, nên đồng hồ lệch cỡ đó phải nhắc. */
export const clockIsOff = (serverTime: string, now: number) => Math.abs(Date.parse(serverTime) - now) > 90_000;
