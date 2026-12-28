import assert from "node:assert/strict";
import test from "node:test";
import { getShiftTiming } from "./shiftTiming";

// 2026-12-29 08:00 giờ VN = 01:00 UTC
const t = (hm: string) => Date.parse(`2026-12-29T${hm}:00+07:00`);

test("dang trong ca va du du lieu thi khong canh bao", () => {
  const res = getShiftTiming(t("08:00"), t("13:30"), t("09:00"), true);
  assert.equal(res.statusText, null);
  assert.deepEqual(res.reasons, []);
});

test("chua toi ca nhung duoi 60 phut chi hien chu, khong hoi xac nhan", () => {
  const res = getShiftTiming(t("08:00"), t("13:30"), t("07:15"), true);
  assert.equal(res.statusText, "Còn 45 phút mới tới ca");
  assert.deepEqual(res.reasons, []);
});

test("mo som hon 60 phut thi hien gio va hoi xac nhan", () => {
  const res = getShiftTiming(t("13:20"), t("18:00"), t("08:00"), true);
  assert.equal(res.statusText, "Còn 5 giờ 20 phút mới tới ca");
  assert.equal(res.reasons.length, 1);
});

test("ca da qua gio thi bao het gio va hoi xac nhan", () => {
  const res = getShiftTiming(t("06:00"), t("13:30"), t("14:00"), true);
  assert.equal(res.statusText, "Ca đã hết giờ lúc 13:30");
  assert.equal(res.reasons.length, 1);
});

test("du lieu offline chua tai xong thi them ly do", () => {
  const res = getShiftTiming(t("08:00"), t("13:30"), t("08:10"), false);
  assert.equal(res.statusText, null);
  assert.equal(res.reasons.length, 1);
});
