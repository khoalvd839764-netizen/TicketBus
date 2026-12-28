import assert from "node:assert/strict";
import test from "node:test";
import { formatTimeOrDate } from "./format";

test("cung ngay chi hien gio", () => {
  const now = Date.parse("2026-12-29T10:00:00+07:00");
  const at = Date.parse("2026-12-29T08:15:00+07:00");
  assert.equal(formatTimeOrDate(at, now), "08:15");
});

test("khac ngay thi kem ngay thang", () => {
  const now = Date.parse("2026-12-29T00:30:00+07:00");
  const at = Date.parse("2026-12-28T23:45:00+07:00");
  assert.equal(formatTimeOrDate(at, now), "23:45 28/12");
});
