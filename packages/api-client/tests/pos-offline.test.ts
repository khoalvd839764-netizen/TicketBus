import assert from "node:assert/strict";
import test from "node:test";
import { base45Encode, cborEncode, decodeDynamicQr, encodeDynamicQr, parseDeviceCertificateBytes, QR_PREFIX } from "../src";
import { L, code, pos, posProof, scan } from "./helpers";

const fill = (n: number, v: number) => new Uint8Array(n).fill(v);
const certBytes = cborEncode([1, 1, fill(16, 1), fill(16, 2), fill(33, 3), 2_000_000_000, fill(8, 4), fill(64, 5)]);
const good = () => encodeDynamicQr(certBytes, 1_800_000_000, fill(8, 7), fill(64, 9));
const inner = () => cborEncode([certBytes, 1_800_000_000, fill(8, 7), fill(64, 9)]);
const asQr = (bytes: number[]) => QR_PREFIX + base45Encode(new Uint8Array(bytes));

test("QR: chỉ nhận đúng dạng CBOR chuẩn, không ký tự thừa", () => {
  assert.equal(decodeDynamicQr(good()).issuedAtSec, 1_800_000_000);
  const raw = [...inner()];
  // độ dài mảng ngoài viết thừa
  assert.throws(() => decodeDynamicQr(asQr([0x98, 4, ...raw.slice(1)])));
  // độ dài chuỗi chứng chỉ viết thừa (0x59 2 byte thay cho 0x58 1 byte)
  assert.equal(raw[1], 0x58);
  assert.throws(() => decodeDynamicQr(asQr([raw[0], 0x59, 0, ...raw.slice(2)])));
  assert.throws(() => decodeDynamicQr(asQr([...raw, 0])));
  for (const extra of ["0", "00", "000", " "]) assert.throws(() => decodeDynamicQr(good() + extra), extra);
});

test("chứng chỉ: viết thừa bên trong lớp chứng chỉ cũng bị từ chối", () => {
  assert.equal(parseDeviceCertificateBytes(certBytes).kind, 1);
  const c = [...certBytes];
  const bad = new Uint8Array([c[0], 0x18, 1, ...c.slice(2)]); // phiên bản 1 viết 2 byte
  assert.throws(() => parseDeviceCertificateBytes(bad));
  assert.throws(() => decodeDynamicQr(encodeDynamicQr(bad, 1_800_000_000, fill(8, 7), fill(64, 9))));
});

test("sync-token: chỉ máy bị thu hồi mới xin được; token chỉ gửi hàng đợi, không lưu", async () => {
  const api = await pos();
  await assert.rejects(async () => L && api.createPosSyncToken(await posProof(api)), code("DEVICE_PROOF_INVALID"));
  api.mock!.revokeDevice();
  api.mock!.endSessions();
  const res = await api.createPosSyncToken(await posProof(api));
  assert.ok(res.sync_token);
  assert.ok(res.expires_in > 0);
  assert.ok(res.revoked_at);
  const acks = await api.syncPosEvents([scan("sync-1")], { accessToken: res.sync_token });
  assert.equal(acks.acks[0].status, "ACCEPTED");
  await assert.rejects(() => api.getCurrentPosShift());
  await assert.rejects(() => api.syncPosEvents([scan("sync-2")], { accessToken: "sai" }), (e: any) => e.problem.status === 401);
});
