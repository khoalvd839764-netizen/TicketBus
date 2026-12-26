import test from "node:test";
import assert from "node:assert/strict";
import { parseCccdQr } from "../src/cccd";

const NOW = Date.parse("2026-12-26T12:00:00+07:00");
const qr = (dob: string) => `079095001234|025123456|Nguyễn Văn A|${dob}|Nam|TP.HCM|10052021`;

test("parseCccdQr bóc tách đủ trường và từ chối ngày sai, ngày tương lai", () => {
  assert.deepEqual(parseCccdQr(qr("15081995"), NOW), {
    cccdNumber: "079095001234",
    fullName: "Nguyễn Văn A",
    birthDateIso: "1995-08-15",
    birthDateDisplay: "15/08/1995",
    birthYear: 1995,
    gender: "Nam",
    hometown: "TP.HCM",
  });
  assert.equal(parseCccdQr(qr("26122026"), NOW)?.birthYear, 2026);
  assert.equal(parseCccdQr(qr("27122026"), NOW), null);
  assert.equal(parseCccdQr(qr("31021995"), NOW), null);
  assert.equal(parseCccdQr(qr("29021995"), NOW), null);
  assert.equal(parseCccdQr("not-a-cccd", NOW), null);
});
