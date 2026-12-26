import { p256 } from "@noble/curves/p256";
import {
  base45Decode,
  base64ToBytesQr,
  bytesToHex,
  bytesToUuid,
  cborDecode,
  cborEncode,
  type CborValue,
} from "@ticketbus/api-client";
import { sha256 } from "./hmac";
import { findServerKey, spkiDerToRawPoint, type ServerKeyRef } from "./qrVerify";

export const CHILD_QR_PREFIX = "TBC1:";

export type ChildQrVerifyResult =
  | { ok: true; childPassId: string; qrVersion: number; validUntil: string }
  | { ok: false; code: "CHILD_QR_INVALID" | "CHILD_QR_EXPIRED" | "CHILD_QR_LOCKED" };

const INVALID = { ok: false, code: "CHILD_QR_INVALID" } as const;

/** Ngày theo giờ Việt Nam (UTC+7) của một mốc đã chỉnh lệch giờ. */
export const vnDate = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

/**
 * Kiểm mã QR in cho trẻ em (TBC1:) hoàn toàn offline trên POS.
 * Khớp định dạng ở docs/06-api/moc-2-3.md và backend/app/core/crypto.py.
 */
export async function verifyChildQrAtPos(
  qr: string,
  opts: {
    serverKeys: ServerKeyRef[];
    /** Phiên bản trong danh sách chặn: chặn mã có phiên bản <= số này; null = mọi phiên bản; undefined = không chặn. */
    blockedVersion: (childPassId: string) => Promise<number | null | undefined>;
    nowMs: number;
  },
): Promise<ChildQrVerifyResult> {
  if (!qr.startsWith(CHILD_QR_PREFIX)) return INVALID;
  let items: CborValue;
  try {
    items = cborDecode(base45Decode(qr.slice(CHILD_QR_PREFIX.length)));
  } catch {
    return INVALID;
  }
  if (!Array.isArray(items) || items.length !== 6) return INVALID;
  const [version, childId, qrVersion, validUntil, keyId, signature] = items;
  if (
    version !== 1 ||
    !(childId instanceof Uint8Array) ||
    childId.length !== 16 ||
    typeof qrVersion !== "number" ||
    typeof validUntil !== "string" ||
    !(keyId instanceof Uint8Array) ||
    !(signature instanceof Uint8Array) ||
    signature.length !== 64
  ) {
    return INVALID;
  }

  const key = findServerKey(opts.serverKeys, bytesToHex(keyId), Math.floor(opts.nowMs / 1000));
  const point = key ? spkiDerToRawPoint(base64ToBytesQr(key.public_key)) : null;
  if (!point) return INVALID;
  try {
    if (!p256.verify(signature, sha256(cborEncode(items.slice(0, 5))), point, { lowS: false })) return INVALID;
  } catch {
    return INVALID;
  }

  // Đủ 16 tuổi là hết hạn: chính ngày sinh nhật đã không dùng được
  if (validUntil <= vnDate(opts.nowMs)) return { ok: false, code: "CHILD_QR_EXPIRED" };
  const childPassId = bytesToUuid(childId);
  const blocked = await opts.blockedVersion(childPassId);
  if (blocked === null || (blocked !== undefined && blocked >= qrVersion)) return { ok: false, code: "CHILD_QR_LOCKED" };
  return { ok: true, childPassId, qrVersion, validUntil };
}
