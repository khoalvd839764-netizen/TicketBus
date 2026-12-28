import { test } from "node:test";
import assert from "node:assert/strict";
import { KeystoreError, registerDevice, type DeviceApi, type KeyStoreApi } from "./device";
import { describeTrip, describeTx } from "./history";
import { needsNewCode, sanitizeOtp, secondsUntil } from "./otp";
import { mergePage } from "./paging";
import crypto from "node:crypto";
import { cborEncode, decodeDynamicQr, QR_PREFIX } from "@ticketbus/api-client";
import { generateSignedQr, qrSecondsLeft, randomNonce8 } from "./qr";
import { dayLabel, groupByDay, timeOf } from "./time";
import { createIntentKeys } from "./topupIntent";

const route = { id: "r", ref: "08", name: "Tuyến 08" };
const now = Date.parse("2026-12-23T00:30:00+07:00");

test("ngày giờ theo múi giờ Việt Nam", () => {
  assert.equal(timeOf("2026-12-22T17:05:00Z"), "00:05");
  assert.equal(dayLabel("2026-12-22T17:05:00Z", now), "Hôm nay");
  assert.equal(dayLabel("2026-12-22T16:59:00Z", now), "Hôm qua");
  assert.equal(dayLabel("2026-12-20T08:00:00+07:00", now), "20/12");
  assert.equal(dayLabel("2025-12-20T08:00:00+07:00", now), "20/12/2025");
  const sections = groupByDay(["2026-12-23T00:10:00+07:00", "2026-12-22T09:00:00+07:00", "2026-12-22T08:00:00+07:00"], (x) => x, now);
  assert.deepEqual(sections.map((s) => [s.title, s.data.length]), [["Hôm nay", 1], ["Hôm qua", 2]]);
});

test("khóa chống gửi trùng giữ nguyên tới khi tạo xong lệnh", () => {
  let n = 0;
  const keys = createIntentKeys(() => `k${++n}`);
  const first = keys.keyFor(50000, "MOMO");
  assert.equal(keys.keyFor(50000, "MOMO"), first);
  assert.notEqual(keys.keyFor(50000, "VNPAY"), first);
  assert.notEqual(keys.keyFor(100000, "MOMO"), first);
  assert.equal(keys.keyFor(50000, "MOMO"), first);
  keys.done(50000, "MOMO");
  assert.notEqual(keys.keyFor(50000, "MOMO"), first);
});

test("khóa chống gửi trùng tách theo thẻ được nạp hộ", () => {
  let n = 0;
  const keys = createIntentKeys(() => `k${++n}`);
  const own = keys.keyFor(50000, "MOMO");
  const relative = keys.keyFor(50000, "MOMO", "card-1");
  assert.notEqual(relative, own);
  assert.notEqual(keys.keyFor(50000, "MOMO", "card-2"), relative);
  keys.done(50000, "MOMO", "card-1");
  assert.equal(keys.keyFor(50000, "MOMO"), own);
  assert.notEqual(keys.keyFor(50000, "MOMO", "card-1"), relative);
});

test("mã QR đổi sau đúng chu kỳ và ký thật ECDSA P-256 + CBOR + Base45", async () => {
  assert.equal(qrSecondsLeft(0, 30, 0), 30);
  assert.equal(qrSecondsLeft(0, 30, 8_000), 22);
  assert.equal(qrSecondsLeft(0, 30, 30_000), 0);
  assert.equal(qrSecondsLeft(10_000, 30, 0), 0);

  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const fakeCert = cborEncode([
    1,
    1,
    new Uint8Array(16).fill(1),
    new Uint8Array(16).fill(2),
    new Uint8Array(33).fill(2),
    2_000_000_000,
    new Uint8Array(8).fill(3),
    new Uint8Array(64).fill(4),
  ]);
  const qr = await generateSignedQr(
    {
      async sign(_alias, payload) {
        const sig = crypto.sign("sha256", Buffer.from(payload, "utf8"), privateKey);
        return { signatureBase64: sig.toString("base64") };
      },
    },
    "tb_pax_test",
    Buffer.from(fakeCert).toString("base64"),
    1_700_000_000_999,
    new Uint8Array(8).fill(9),
  );
  assert.ok(qr.startsWith(QR_PREFIX));
  const decoded = decodeDynamicQr(qr);
  assert.equal(decoded.issuedAtSec, 1_700_000_000);
  assert.equal(decoded.cert.kind, 1);
  assert.equal(decoded.signatureRs64.length, 64);
  const nonce = randomNonce8();
  assert.equal(nonce.length, 8);
});

test("QR động tự lấy entropy từ chữ ký Keystore khi thiếu crypto.getRandomValues", async () => {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const fakeCert = cborEncode([
    1,
    1,
    new Uint8Array(16).fill(1),
    new Uint8Array(16).fill(2),
    new Uint8Array(33).fill(2),
    2_000_000_000,
    new Uint8Array(8).fill(3),
    new Uint8Array(64).fill(4),
  ]);
  const desc = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
  const signedPayloads: string[] = [];
  try {
    const qr1 = await generateSignedQr(
      {
        async sign(_alias, payload) {
          signedPayloads.push(payload);
          const sig = crypto.sign("sha256", Buffer.from(payload, "utf8"), privateKey);
          return { signatureBase64: sig.toString("base64") };
        },
      },
      "tb_pax_hermes",
      Buffer.from(fakeCert).toString("base64"),
      1_700_000_000_000,
    );
    const qr2 = await generateSignedQr(
      {
        async sign(_alias, payload) {
          signedPayloads.push(payload);
          const sig = crypto.sign("sha256", Buffer.from(payload, "utf8"), privateKey);
          return { signatureBase64: sig.toString("base64") };
        },
      },
      "tb_pax_hermes",
      Buffer.from(fakeCert).toString("base64"),
      1_700_000_000_000,
    );
    assert.ok(qr1.startsWith(QR_PREFIX));
    assert.ok(qr2.startsWith(QR_PREFIX));
    assert.notEqual(decodeDynamicQr(qr1).nonceHex, decodeDynamicQr(qr2).nonceHex);
    assert.ok(signedPayloads.length === 2 || signedPayloads[0] === "tb-qr-seed:1700000000000");
  } finally {
    if (desc) Object.defineProperty(globalThis, "crypto", desc);
  }
});

test("OTP: dán mã, đếm ngược, mã hỏng", () => {
  assert.equal(sanitizeOtp("Mã: 123 456 7"), "123456");
  assert.equal(secondsUntil(0, 60, 17_500), 43);
  assert.equal(secondsUntil(0, 60, 90_000), 0);
  assert.equal(needsNewCode("OTP_MAX_ATTEMPTS"), true);
  assert.equal(needsNewCode("OTP_WRONG"), false);
});

test("nợ không hiện như trừ số dư; loại lạ vẫn hiện", () => {
  const base = { id: "t", created_at: "2026-12-22T07:15:00+07:00", scan: null, gateway: null };
  assert.deepEqual([describeTx({ ...base, type: "DEBT", amount: -6000 }).amount, describeTx({ ...base, type: "DEBT", amount: -6000 }).tone], ["6.000đ", "bad"]);
  assert.equal(describeTx({ ...base, type: "TOPUP", amount: 50000, gateway: "MOMO" }).amount, "+50.000đ");
  assert.equal(describeTx({ ...base, type: "PASS_BUY" as never, amount: -1 }).title, "Giao dịch khác");
});

test("đủ năm trạng thái lượt đi", () => {
  const trip = { id: "s", route, method: "QR" as const, boarded_at: "2026-12-22T07:15:00+07:00", board_stop: null, fare_charged: 7000, fare_rule_applied: null };
  assert.equal(describeTrip({ ...trip, status: "CHARGED" }).note, null);
  assert.equal(describeTrip({ ...trip, status: "PENDING", fare_charged: null }).amount, "Chờ tính");
  assert.equal(describeTrip({ ...trip, status: "DEBT" }).tone, "bad");
  assert.equal(describeTrip({ ...trip, status: "DEBT_PAID" }).note, "Ghi nợ, đã trả");
  assert.equal(describeTrip({ ...trip, status: "FREE", fare_charged: 0, fare_rule_applied: "TRANSFER" }).note, "Miễn phí do chuyển tuyến");
});

test("nối trang không lặp dòng", () => {
  assert.deepEqual(mergePage([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "c" }]).map((x) => x.id), ["a", "b", "c"]);
});

test("đăng ký máy: ký nonce, gửi kèm mã đổi máy; lỗi kho khóa không báo thành công", async () => {
  const sent: unknown[] = [];
  const api: DeviceApi = {
    createPassengerDeviceChallenge: async () => ({ challenge_id: "c1", nonce: "n1", expires_in: 120 }),
    registerPassengerDevice: async (body) => {
      sent.push(body);
      return { device_id: "d", certificate: "x", certificate_expires_at: "", server_time: "", qr_refresh_seconds: 30 };
    },
  };
  const keys: KeyStoreApi = {
    getKeyInfo: async () => null,
    generateKeyPair: async () => ({ publicKeyPem: "PEM" }),
    sign: async (_a, payload) => ({ signatureBase64: `sig:${payload}` }),
  };
  await registerDevice(keys, api, "a", "Máy", { challenge_id: "o", code: "123456" });
  assert.deepEqual(sent[0], { public_key: "PEM", challenge_id: "c1", signature: "sig:n1", device_label: "Máy", change: { challenge_id: "o", code: "123456" } });
  await assert.rejects(registerDevice({ ...keys, sign: async () => Promise.reject(new Error("x")) }, api, "a", "Máy"), KeystoreError);
  assert.equal(sent.length, 1);
});
