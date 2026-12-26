import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { p256 } from "@noble/curves/p256";
import { base45Decode, base45Encode, buildQrBodyToSign, bytesToBase64Qr, bytesToHex, cborEncode, derSignatureToRs64 } from "@ticketbus/api-client";
import { sha256 } from "./hmac";
import { verifyDynamicQrAtPos } from "./qrVerify";

const now = 1_800_000_000;

function make() {
  const sv = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const dv = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = new Uint8Array(sv.publicKey.export({ type: "spki", format: "der" }));
  const kid = sha256(spki).slice(0, 8);
  const point = p256.ProjectivePoint.fromHex(new Uint8Array(dv.publicKey.export({ type: "spki", format: "der" })).slice(26)).toRawBytes(true);
  const body = [1, 1, new Uint8Array(16).fill(1), new Uint8Array(16).fill(2), point, now + 999, kid];
  const sign = (data: Uint8Array | string, key: crypto.KeyObject) => derSignatureToRs64(new Uint8Array(crypto.sign("sha256", Buffer.from(data), key)));
  const cert = cborEncode([...body, sign(cborEncode(body), sv.privateKey)]);
  const nonce = new Uint8Array(8).fill(7);
  const sig = sign(bytesToBase64Qr(buildQrBodyToSign(cert, now, nonce)), dv.privateKey);
  const opts = { serverKeys: [{ key_id: bytesToHex(kid), public_key: bytesToBase64Qr(spki), valid_to: null }], isDeviceRevoked: () => false, nowSec: now };
  return { good: cborEncode([cert, now, nonce, sig]), opts };
}

const verify = (bytes: Uint8Array, opts: Parameters<typeof verifyDynamicQrAtPos>[1]) => verifyDynamicQrAtPos("TB1:" + base45Encode(bytes), opts).ok;

test("mã CBOR viết thừa byte độ dài bị từ chối như server", () => {
  const { good, opts } = make();
  assert.equal(verify(good, opts), true);
  assert.equal(verify(new Uint8Array([0x98, 4, ...good.slice(1)]), opts), false);
  assert.equal(verify(new Uint8Array([...good, 0]), opts), false);
});

test("sửa bất kỳ byte nào của mã cũng bị từ chối", () => {
  const { good, opts } = make();
  for (let i = 0; i < good.length; i += 1) {
    for (const flip of [0x01, 0x80]) {
      const bad = Uint8Array.from(good);
      bad[i] ^= flip;
      assert.equal(verify(bad, opts), false, `byte ${i}`);
    }
  }
  assert.deepEqual(base45Decode(base45Encode(good)), good);
});
