import { p256 } from "@noble/curves/p256";
import {
  base64ToBytesQr,
  bytesToBase64Qr,
  bytesToHex,
  decodeDynamicQr,
  type DecodedDynamicQr,
} from "@ticketbus/api-client";
import { sha256, utf8Bytes } from "./hmac";

export interface ServerKeyRef {
  key_id: string;
  public_key: string; // base64 SPKI DER
  valid_to: number | string | null;
}

export type QrVerifyResult =
  | {
      ok: true;
      userId: string;
      deviceId: string;
      issuedAtSec: number;
      nonceHex: string;
    }
  | {
      ok: false;
      code: "QR_INVALID" | "QR_EXPIRED" | "DEVICE_CERT_REVOKED";
    };

/** Trích 65 byte uncompressed (hoặc 33 byte compressed) point P-256 từ SPKI DER. */
export function spkiDerToRawPoint(spki: Uint8Array): Uint8Array | null {
  // SPKI DER chuẩn cho ECDSA P-256 uncompressed: 26 byte header + 65 byte (0x04 || X || Y) = 91 byte
  if (spki.length === 91 && spki[26] === 0x04) {
    return spki.slice(26);
  }
  // compressed: 26 byte header + 33 byte (0x02/0x03 || X) = 59 byte
  if (spki.length === 59 && (spki[26] === 0x02 || spki[26] === 0x03)) {
    return spki.slice(26);
  }
  return null;
}

/** Khóa server còn hạn khớp `key_id` ghi trong mã. */
export function findServerKey(serverKeys: ServerKeyRef[], keyIdHex: string, nowSec: number): ServerKeyRef | undefined {
  return serverKeys.find((k) => {
    const keyId = bytesToHex(sha256(base64ToBytesQr(k.public_key)).slice(0, 8));
    if (keyId !== keyIdHex && k.key_id !== keyIdHex) return false;
    if (k.valid_to != null) {
      const expMs = typeof k.valid_to === "number" ? k.valid_to : Date.parse(k.valid_to);
      if (Number.isFinite(expMs) && expMs <= nowSec * 1000) return false;
    }
    return true;
  });
}

/**
 * Xác thực QR động TB1 hoàn toàn offline trên POS:
 * 1. Giải mã Base45 + CBOR.
 * 2. Chứng chỉ thiết bị do server ký (khớp server_keys theo key_id), đúng loại PASSENGER_PHONE, còn hạn.
 * 3. Device ID không nằm trong revoked_certs.
 * 4. Chữ ký thiết bị ECDSA P-256/SHA-256 hợp lệ trên base64(CBOR([cert, ts, nonce])).
 * 5. Timestamp lệch giờ POS đã chỉnh không quá maxSkewSeconds (mặc định 90s).
 */
export function verifyDynamicQrAtPos(
  qr: string,
  opts: {
    serverKeys: ServerKeyRef[];
    isDeviceRevoked: (deviceId: string) => boolean;
    nowSec: number;
    maxSkewSeconds?: number;
  },
): QrVerifyResult {
  let decoded: DecodedDynamicQr;
  try {
    decoded = decodeDynamicQr(qr);
  } catch {
    return { ok: false, code: "QR_INVALID" };
  }

  const { cert, issuedAtSec, nonceHex, bodyBytes, signatureRs64 } = decoded;
  // Loại 1 = PASSENGER_PHONE
  if (cert.kind !== 1) return { ok: false, code: "QR_INVALID" };

  // 1. Tìm khóa công khai server theo key_id
  const matchedKey = findServerKey(opts.serverKeys, cert.keyIdHex, opts.nowSec);
  if (!matchedKey) return { ok: false, code: "QR_INVALID" };

  const serverSpki = base64ToBytesQr(matchedKey.public_key);
  const serverPoint = spkiDerToRawPoint(serverSpki);
  if (!serverPoint) return { ok: false, code: "QR_INVALID" };

  // 2. Xác thực chữ ký server trên chứng chỉ (raw bytes CBOR 7 phần tử đầu)
  const certMsgHash = sha256(cert.bodyBytes);
  let certValid = false;
  try {
    certValid = p256.verify(cert.signatureRs64, certMsgHash, serverPoint, { lowS: false });
  } catch {
    certValid = false;
  }
  if (!certValid) return { ok: false, code: "QR_INVALID" };

  // 3. Kiểm hạn chứng chỉ & danh sách thu hồi
  if (cert.expiresAt <= opts.nowSec) return { ok: false, code: "QR_INVALID" };
  if (opts.isDeviceRevoked(cert.deviceId)) return { ok: false, code: "DEVICE_CERT_REVOKED" };

  // 4. Xác thực chữ ký thiết bị trên base64(bodyBytes) (khớp TbKeystoreModule.kt)
  const bodyB64Bytes = utf8Bytes(bytesToBase64Qr(bodyBytes));
  const bodyHash = sha256(bodyB64Bytes);
  let sigValid = false;
  try {
    sigValid = p256.verify(signatureRs64, bodyHash, cert.compressedPubKey, { lowS: false });
  } catch {
    sigValid = false;
  }
  if (!sigValid) return { ok: false, code: "QR_INVALID" };

  // 5. Kiểm hạn 90 giây
  const maxSkew = opts.maxSkewSeconds ?? 90;
  if (Math.abs(opts.nowSec - issuedAtSec) > maxSkew) {
    return { ok: false, code: "QR_EXPIRED" };
  }

  return {
    ok: true,
    userId: cert.subjectId,
    deviceId: cert.deviceId,
    issuedAtSec,
    nonceHex,
  };
}

/** Thư viện dựng bảng tính ở lần kiểm chữ ký đầu tiên; gọi trước để khách đầu tiên không phải chờ. */
export function warmUpQrVerify(): void {
  const key = new Uint8Array(32).fill(1);
  const hash = new Uint8Array(32).fill(2);
  p256.verify(p256.sign(hash, key), hash, p256.getPublicKey(key));
}
