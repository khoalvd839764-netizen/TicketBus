/**
 * Pure TypeScript SHA-256 & HMAC-SHA256 for POS event signing (zero native deps).
 * Formula matches backend: HMAC-SHA256(hmac_key, (prev_hmac ?? "") + payload_utf8) in base64.
 */
import { sha256, utf8Bytes } from "@ticketbus/api-client";

export { sha256, sha256Hex, utf8Bytes } from "@ticketbus/api-client";

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function bytesToBase64(bytes: Uint8Array): string {
  let res = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    res += B64[(triplet >> 18) & 63];
    res += B64[(triplet >> 12) & 63];
    res += i + 1 < bytes.length ? B64[(triplet >> 6) & 63] : "=";
    res += i + 2 < bytes.length ? B64[triplet & 63] : "=";
  }
  return res;
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64.indexOf(clean[i]);
    const b = i + 1 < clean.length ? B64.indexOf(clean[i + 1]) : 0;
    const c = i + 2 < clean.length ? B64.indexOf(clean[i + 2]) : -1;
    const d = i + 3 < clean.length ? B64.indexOf(clean[i + 3]) : -1;
    out.push((a << 2) | (b >> 4));
    if (c >= 0) out.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(out);
}

export function hmacSha256Base64(keyB64: string, prevHmacB64: string | null, payload: string): string {
  return bytesToBase64(hmacBytes(keyB64, (prevHmacB64 ?? "") + payload));
}

export function hmacSha256Hex(keyB64: string, prevHmacHex: string | null, payload: string): string {
  return toHex(hmacBytes(keyB64, (prevHmacHex ?? "") + payload));
}

function hmacBytes(keyB64: string, message: string): Uint8Array {
  const rawKey = base64ToBytes(keyB64);
  const key = rawKey.length > 64 ? sha256(rawKey) : rawKey;
  const paddedKey = new Uint8Array(64);
  paddedKey.set(key);

  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    ipad[i] = paddedKey[i] ^ 0x36;
    opad[i] = paddedKey[i] ^ 0x5c;
  }
  const msg = utf8Bytes(message);
  const innerInput = new Uint8Array(64 + msg.length);
  innerInput.set(ipad);
  innerInput.set(msg, 64);
  const innerHash = sha256(innerInput);

  const outerInput = new Uint8Array(64 + 32);
  outerInput.set(opad);
  outerInput.set(innerHash, 64);
  return sha256(outerInput);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Mã băm CCCD: HMAC-SHA256(cccd_hash_key, 12 chữ số). Không giữ số gốc. */
export function cccdHash(keyB64: string, cccdNumber: string): string {
  return toHex(hmacBytes(keyB64, cccdNumber));
}
