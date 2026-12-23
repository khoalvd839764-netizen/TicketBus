/**
 * Mã hóa/giải mã Base45 và CBOR tối giản cho chứng chỉ thiết bị & QR động TicketBus.
 * Chuẩn nhị phân khớp byte-for-byte với backend/app/core/crypto.py (cbor2).
 */

import { utf8Bytes } from "./sha256";

const B45 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:";
const B45_MAP = new Map<string, number>();
for (let i = 0; i < B45.length; i += 1) B45_MAP.set(B45[i], i);

export const QR_PREFIX = "TB1:";
export const CERT_VERSION = 1;

export type CborValue = number | string | Uint8Array | CborValue[];

export function base45Encode(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 2) {
    if (i + 1 < bytes.length) {
      let x = (bytes[i] << 8) | bytes[i + 1];
      const c = x % 45;
      x = Math.floor(x / 45);
      const d = x % 45;
      const e = Math.floor(x / 45);
      out += B45[c] + B45[d] + B45[e];
    } else {
      const x = bytes[i];
      const c = x % 45;
      const d = Math.floor(x / 45);
      out += B45[c] + B45[d];
    }
  }
  return out;
}

export function base45Decode(str: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < str.length; i += 3) {
    if (i + 2 < str.length) {
      const c = B45_MAP.get(str[i]);
      const d = B45_MAP.get(str[i + 1]);
      const e = B45_MAP.get(str[i + 2]);
      if (c === undefined || d === undefined || e === undefined) throw new Error("Base45 không hợp lệ.");
      const x = c + d * 45 + e * 2025;
      if (x > 0xffff) throw new Error("Base45 tràn giá trị.");
      out.push((x >> 8) & 0xff, x & 0xff);
    } else if (i + 1 < str.length) {
      const c = B45_MAP.get(str[i]);
      const d = B45_MAP.get(str[i + 1]);
      if (c === undefined || d === undefined) throw new Error("Base45 không hợp lệ.");
      const x = c + d * 45;
      if (x > 0xff) throw new Error("Base45 tràn giá trị.");
      out.push(x & 0xff);
    } else {
      throw new Error("Base45 sai độ dài.");
    }
  }
  return new Uint8Array(out);
}

function encodeHead(major: number, value: number, out: number[]): void {
  const prefix = major << 5;
  if (value < 24) {
    out.push(prefix | value);
  } else if (value <= 0xff) {
    out.push(prefix | 24, value);
  } else if (value <= 0xffff) {
    out.push(prefix | 25, (value >> 8) & 0xff, value & 0xff);
  } else if (value <= 0xffffffff) {
    out.push(
      prefix | 26,
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    );
  } else {
    const hi = Math.floor(value / 0x100000000);
    const lo = value >>> 0;
    out.push(
      prefix | 27,
      (hi >>> 24) & 0xff,
      (hi >>> 16) & 0xff,
      (hi >>> 8) & 0xff,
      hi & 0xff,
      (lo >>> 24) & 0xff,
      (lo >>> 16) & 0xff,
      (lo >>> 8) & 0xff,
      lo & 0xff,
    );
  }
}

export function cborEncode(val: CborValue): Uint8Array {
  const out: number[] = [];
  const write = (v: CborValue): void => {
    if (typeof v === "number") {
      if (!Number.isInteger(v) || v < 0) throw new Error("CBOR chỉ hỗ trợ số nguyên không âm.");
      encodeHead(0, v, out);
    } else if (typeof v === "string") {
      const text = utf8Bytes(v);
      encodeHead(3, text.length, out);
      for (let i = 0; i < text.length; i += 1) out.push(text[i]);
    } else if (v instanceof Uint8Array) {
      encodeHead(2, v.length, out);
      for (let i = 0; i < v.length; i += 1) out.push(v[i]);
    } else if (Array.isArray(v)) {
      encodeHead(4, v.length, out);
      for (const item of v) write(item);
    } else {
      throw new Error("Kiểu CBOR không hỗ trợ.");
    }
  };
  write(val);
  return new Uint8Array(out);
}

export function cborDecode(bytes: Uint8Array): CborValue {
  let pos = 0;
  const readLen = (addl: number): number => {
    if (addl < 24) return addl;
    if (addl === 24) {
      if (pos >= bytes.length) throw new Error("CBOR thiếu byte.");
      return bytes[pos++];
    }
    if (addl === 25) {
      if (pos + 2 > bytes.length) throw new Error("CBOR thiếu byte.");
      const v = (bytes[pos] << 8) | bytes[pos + 1];
      pos += 2;
      return v;
    }
    if (addl === 26) {
      if (pos + 4 > bytes.length) throw new Error("CBOR thiếu byte.");
      const v = ((bytes[pos] << 24) >>> 0) + (bytes[pos + 1] << 16) + (bytes[pos + 2] << 8) + bytes[pos + 3];
      pos += 4;
      return v;
    }
    if (addl === 27) {
      if (pos + 8 > bytes.length) throw new Error("CBOR thiếu byte.");
      const hi = ((bytes[pos] << 24) >>> 0) + (bytes[pos + 1] << 16) + (bytes[pos + 2] << 8) + bytes[pos + 3];
      const lo = ((bytes[pos + 4] << 24) >>> 0) + (bytes[pos + 5] << 16) + (bytes[pos + 6] << 8) + bytes[pos + 7];
      pos += 8;
      return hi * 0x100000000 + lo;
    }
    throw new Error("CBOR length không hỗ trợ.");
  };
  const read = (): CborValue => {
    if (pos >= bytes.length) throw new Error("CBOR rỗng.");
    const b = bytes[pos++];
    const major = b >> 5;
    const addl = b & 0x1f;
    if (major === 0) return readLen(addl);
    if (major === 2) {
      const len = readLen(addl);
      if (pos + len > bytes.length) throw new Error("CBOR bytes bị cắt.");
      const slice = bytes.slice(pos, pos + len);
      pos += len;
      return slice;
    }
    if (major === 3) {
      const len = readLen(addl);
      if (pos + len > bytes.length) throw new Error("CBOR text bị cắt.");
      // Không dùng TextDecoder: Hermes trên máy Android không có
      const hex = Array.from(bytes.slice(pos, pos + len), (x) => `%${x.toString(16).padStart(2, "0")}`).join("");
      pos += len;
      return decodeURIComponent(hex);
    }
    if (major === 4) {
      const len = readLen(addl);
      const arr: CborValue[] = [];
      for (let i = 0; i < len; i += 1) arr.push(read());
      return arr;
    }
    throw new Error("CBOR major type không hỗ trợ.");
  };
  const result = read();
  if (pos !== bytes.length) throw new Error("CBOR có byte thừa.");
  return result;
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function base64ToBytesQr(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, "");
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_CHARS.indexOf(clean[i]);
    const b = i + 1 < clean.length ? B64_CHARS.indexOf(clean[i + 1]) : 0;
    const c = i + 2 < clean.length ? B64_CHARS.indexOf(clean[i + 2]) : -1;
    const d = i + 3 < clean.length ? B64_CHARS.indexOf(clean[i + 3]) : -1;
    out.push((a << 2) | (b >> 4));
    if (c >= 0) out.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out.push(((c & 3) << 6) | d);
  }
  return new Uint8Array(out);
}

export function bytesToBase64Qr(bytes: Uint8Array): string {
  let res = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triplet = (a << 16) | (b << 8) | c;
    res += B64_CHARS[(triplet >> 18) & 63];
    res += B64_CHARS[(triplet >> 12) & 63];
    res += i + 1 < bytes.length ? B64_CHARS[(triplet >> 6) & 63] : "=";
    res += i + 2 < bytes.length ? B64_CHARS[triplet & 63] : "=";
  }
  return res;
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function bytesToUuid(bytes: Uint8Array): string {
  const h = bytesToHex(bytes);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** Chuyển chữ ký ECDSA DER (từ Android Keystore) sang định dạng raw r||s 64 byte. */
export function derSignatureToRs64(der: Uint8Array): Uint8Array {
  if (der.length === 64) return der;
  let pos = 0;
  if (der[pos++] !== 0x30) throw new Error("DER signature không hợp lệ.");
  const seqLen = der[pos++];
  if (seqLen & 0x80) pos += seqLen & 0x7f;
  const readInt = (): Uint8Array => {
    if (der[pos++] !== 0x02) throw new Error("DER int không hợp lệ.");
    const len = der[pos++];
    let slice = der.slice(pos, pos + len);
    pos += len;
    if (slice.length > 32 && slice[0] === 0) slice = slice.slice(slice.length - 32);
    const padded = new Uint8Array(32);
    padded.set(slice, 32 - slice.length);
    return padded;
  };
  const r = readInt();
  const s = readInt();
  const out = new Uint8Array(64);
  out.set(r, 0);
  out.set(s, 32);
  return out;
}

export interface DecodedCert {
  version: number;
  kind: number;
  deviceId: string;
  subjectId: string;
  compressedPubKey: Uint8Array;
  expiresAt: number;
  keyIdHex: string;
  signatureRs64: Uint8Array;
  bodyBytes: Uint8Array;
  rawBytes: Uint8Array;
}

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Như server: chỉ nhận dạng CBOR chuẩn. Giải mã xong mã hóa lại phải trùng từng byte,
 * nếu không POS offline cho qua mã mà server sẽ từ chối (không trừ tiền được).
 */
function cborDecodeCanonical(bytes: Uint8Array): CborValue {
  const val = cborDecode(bytes);
  if (!sameBytes(cborEncode(val), bytes)) throw new Error("CBOR không đúng dạng chuẩn.");
  return val;
}

export function parseDeviceCertificateBytes(rawBytes: Uint8Array): DecodedCert {
  const val = cborDecodeCanonical(rawBytes);
  if (!Array.isArray(val) || val.length !== 8) throw new Error("Chứng chỉ sai cấu trúc.");
  const [version, kind, deviceId, subjectId, pubKey, expiresAt, keyId, sig] = val;
  if (
    typeof version !== "number" ||
    version !== CERT_VERSION ||
    typeof kind !== "number" ||
    !(deviceId instanceof Uint8Array) ||
    deviceId.length !== 16 ||
    !(subjectId instanceof Uint8Array) ||
    subjectId.length !== 16 ||
    !(pubKey instanceof Uint8Array) ||
    pubKey.length !== 33 ||
    typeof expiresAt !== "number" ||
    !(keyId instanceof Uint8Array) ||
    keyId.length !== 8 ||
    !(sig instanceof Uint8Array) ||
    sig.length !== 64
  ) {
    throw new Error("Chứng chỉ sai trường dữ liệu.");
  }
  return {
    version,
    kind,
    deviceId: bytesToUuid(deviceId),
    subjectId: bytesToUuid(subjectId),
    compressedPubKey: pubKey,
    expiresAt,
    keyIdHex: bytesToHex(keyId),
    signatureRs64: sig,
    bodyBytes: cborEncode(val.slice(0, 7)),
    rawBytes,
  };
}

export function buildQrBodyToSign(certBytes: Uint8Array, timestampSec: number, nonceBytes: Uint8Array): Uint8Array {
  return cborEncode([certBytes, timestampSec, nonceBytes]);
}

export function encodeDynamicQr(
  certBytes: Uint8Array,
  timestampSec: number,
  nonceBytes: Uint8Array,
  signatureRs64: Uint8Array,
): string {
  if (signatureRs64.length !== 64) throw new Error("Chữ ký QR phải đúng 64 byte (r||s).");
  return QR_PREFIX + base45Encode(cborEncode([certBytes, timestampSec, nonceBytes, signatureRs64]));
}

export interface DecodedDynamicQr {
  cert: DecodedCert;
  issuedAtSec: number;
  nonceHex: string;
  bodyBytes: Uint8Array;
  signatureRs64: Uint8Array;
}

export function decodeDynamicQr(qr: string): DecodedDynamicQr {
  if (!qr.startsWith(QR_PREFIX)) throw new Error("Mã QR không đúng định dạng TicketBus.");
  const text = qr.slice(QR_PREFIX.length);
  const raw = base45Decode(text);
  if (base45Encode(raw) !== text) throw new Error("Base45 không đúng dạng chuẩn.");
  const val = cborDecodeCanonical(raw);
  if (!Array.isArray(val) || val.length !== 4) throw new Error("Payload QR sai cấu trúc.");
  const [certBytes, issuedAtSec, nonceBytes, sigBytes] = val;
  if (
    !(certBytes instanceof Uint8Array) ||
    typeof issuedAtSec !== "number" ||
    !(nonceBytes instanceof Uint8Array) ||
    nonceBytes.length < 4 ||
    !(sigBytes instanceof Uint8Array) ||
    sigBytes.length !== 64
  ) {
    throw new Error("Payload QR sai trường dữ liệu.");
  }
  const cert = parseDeviceCertificateBytes(certBytes);
  return {
    cert,
    issuedAtSec,
    nonceHex: bytesToHex(nonceBytes),
    bodyBytes: cborEncode([certBytes, issuedAtSec, nonceBytes]),
    signatureRs64: sigBytes,
  };
}
