import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { p256 } from "@noble/curves/p256";
import {
  buildQrBodyToSign,
  bytesToBase64Qr,
  bytesToHex,
  cborEncode,
  derSignatureToRs64,
  encodeDynamicQr,
} from "@ticketbus/api-client";
import { classifyCode } from "./codes";
import { sha256 } from "./hmac";
import { createNfcReader } from "./nfc";
import { verifyDynamicQrAtPos } from "./qrVerify";

function buildCertAndQr(opts: {
  issuedAtSec: number;
  expiresAtSec: number;
  tamperBody?: boolean;
  wrongServerKey?: boolean;
}) {
  const server = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const otherServer = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const serverSpki = server.publicKey.export({ type: "spki", format: "der" });
  const signerServer = opts.wrongServerKey ? otherServer : server;
  const keyId = sha256(new Uint8Array(serverSpki)).slice(0, 8);

  const device = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const devSpki = device.publicKey.export({ type: "spki", format: "der" });
  // Extract uncompressed point (65 bytes) and compress to 33 bytes via noble
  const devUncompressed = new Uint8Array(devSpki).slice(26);
  const devCompressed = p256.ProjectivePoint.fromHex(devUncompressed).toRawBytes(true);

  const deviceIdBytes = new Uint8Array(16).fill(0x11);
  const userIdBytes = new Uint8Array(16).fill(0x22);
  const certBody = [1, 1, deviceIdBytes, userIdBytes, devCompressed, opts.expiresAtSec, keyId];
  const certBodyBytes = cborEncode(certBody);
  const certSigDer = crypto.sign("sha256", Buffer.from(certBodyBytes), signerServer.privateKey);
  const certSigRs64 = derSignatureToRs64(new Uint8Array(certSigDer));
  const certBytes = cborEncode([...certBody, certSigRs64]);

  const nonceBytes = new Uint8Array(8).fill(0xaa);
  const bodyBytes = buildQrBodyToSign(certBytes, opts.issuedAtSec, nonceBytes);
  const qrSigDer = crypto.sign("sha256", Buffer.from(bytesToBase64Qr(bodyBytes), "utf8"), device.privateKey);
  const qrSigRs64 = derSignatureToRs64(new Uint8Array(qrSigDer));
  if (opts.tamperBody) qrSigRs64[0] ^= 0xff;

  const qr = encodeDynamicQr(certBytes, opts.issuedAtSec, nonceBytes, qrSigRs64);
  return {
    qr,
    deviceId: "11111111-1111-1111-1111-111111111111",
    userId: "22222222-2222-2222-2222-222222222222",
    serverKeys: [
      {
        key_id: bytesToHex(keyId),
        public_key: Buffer.from(serverSpki).toString("base64"),
        valid_to: null,
      },
    ],
  };
}

test("POS xác thực QR động TB1 offline: hợp lệ, quá 90s, thu hồi, sửa chữ ký, từ chối DEVQR", () => {
  const now = 1_700_000_000;
  const okCase = buildCertAndQr({ issuedAtSec: now - 10, expiresAtSec: now + 3600 });
  const rOk = verifyDynamicQrAtPos(okCase.qr, {
    serverKeys: okCase.serverKeys,
    isDeviceRevoked: () => false,
    nowSec: now,
    maxSkewSeconds: 90,
  });
  assert.equal(rOk.ok, true);
  if (rOk.ok) {
    assert.equal(rOk.userId, okCase.userId);
    assert.equal(rOk.deviceId, okCase.deviceId);
  }

  // Quá 90s -> QR_EXPIRED
  const expired = buildCertAndQr({ issuedAtSec: now - 95, expiresAtSec: now + 3600 });
  const rExp = verifyDynamicQrAtPos(expired.qr, {
    serverKeys: expired.serverKeys,
    isDeviceRevoked: () => false,
    nowSec: now,
    maxSkewSeconds: 90,
  });
  assert.deepEqual(rExp, { ok: false, code: "QR_EXPIRED" });

  // Máy khách bị thu hồi -> DEVICE_CERT_REVOKED
  const rRev = verifyDynamicQrAtPos(okCase.qr, {
    serverKeys: okCase.serverKeys,
    isDeviceRevoked: (id) => id === okCase.deviceId,
    nowSec: now,
    maxSkewSeconds: 90,
  });
  assert.deepEqual(rRev, { ok: false, code: "DEVICE_CERT_REVOKED" });

  // Sửa chữ ký -> QR_INVALID
  const tampered = buildCertAndQr({ issuedAtSec: now, expiresAtSec: now + 3600, tamperBody: true });
  const rTam = verifyDynamicQrAtPos(tampered.qr, {
    serverKeys: tampered.serverKeys,
    isDeviceRevoked: () => false,
    nowSec: now,
  });
  assert.deepEqual(rTam, { ok: false, code: "QR_INVALID" });

  // Sai server key -> QR_INVALID
  const wrongKey = buildCertAndQr({ issuedAtSec: now, expiresAtSec: now + 3600, wrongServerKey: true });
  const rWrong = verifyDynamicQrAtPos(wrongKey.qr, {
    serverKeys: wrongKey.serverKeys,
    isDeviceRevoked: () => false,
    nowSec: now,
  });
  assert.deepEqual(rWrong, { ok: false, code: "QR_INVALID" });

  // DEVQR bị từ chối hoàn toàn
  const rDev = verifyDynamicQrAtPos("DEVQR:abc:1700000000", {
    serverKeys: okCase.serverKeys,
    isDeviceRevoked: () => false,
    nowSec: now,
  });
  assert.deepEqual(rDev, { ok: false, code: "QR_INVALID" });
});

test("NFC wrapper hoạt động an toàn khi máy không có NFC native module", async () => {
  const nfc = createNfcReader();
  assert.equal(await nfc.isSupported(), false);
  await nfc.start(() => {});
  await nfc.stop();
});

test("Mã vé kết thúc bằng dấu cách (Base45) được giữ nguyên", () => {
  assert.deepEqual(classifyCode("TB1:ABC "), { type: "TICKET", qr: "TB1:ABC " });
});
