import assert from "node:assert/strict";
import test from "node:test";
import { addMonths, isIsoDate, monthGrid, relativeTime, vnDate, vnTime, weekStartOf, weekTitle } from "./vnTime";

test("ngay gio theo gio Viet Nam, khong theo mui gio may", () => {
  // 18:30 UTC ngay 22 la 01:30 ngay 23 o Viet Nam
  assert.equal(vnDate("2026-12-22T18:30:00Z"), "2026-12-23");
  assert.equal(vnTime("2026-12-22T18:30:00Z"), "01:30");
});

test("tuan, thang va luoi lich", () => {
  assert.equal(weekStartOf("2026-12-27"), "2026-12-21");
  assert.equal(weekTitle("2026-12-21"), "Tuần 21 đến 27/12");
  assert.equal(weekTitle("2026-12-28"), "Tuần 28/12 đến 03/01");
  assert.equal(addMonths("2026-12", 1), "2027-01");
  const grid = monthGrid("2026-12");
  assert.deepEqual(grid[0], [null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
  assert.ok(grid.every((row) => row.length === 7));
  assert.equal(isIsoDate("2027-02-30"), false);
});

test("thoi gian thong bao", () => {
  const now = Date.parse("2026-12-22T09:00:00+07:00");
  assert.equal(relativeTime("2026-12-22T08:50:00+07:00", now), "10 phút trước");
  assert.equal(relativeTime("2026-12-21T16:20:00+07:00", now), "Hôm qua, 16:20");
  assert.equal(relativeTime("2026-12-18T09:00:00+07:00", now), "18/12, 09:00");
});
