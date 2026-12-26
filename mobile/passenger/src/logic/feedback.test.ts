import assert from "node:assert/strict";
import { test } from "node:test";
import { dayText, occurredAt, timeText } from "./feedback";

test("ngày giờ khách nhập", () => {
  const now = new Date(2027, 0, 2, 12, 0);
  assert.equal(occurredAt("02/01", "07:30", now)?.getTime(), new Date(2027, 0, 2, 7, 30).getTime());
  assert.equal(occurredAt("31/12", "23:00", now)?.getFullYear(), 2026);
  assert.equal(occurredAt("31/02", "07:00", now), null);
  assert.equal(occurredAt("02/01", "25:00", now), null);
  assert.equal(occurredAt("hôm qua", "07:00", now), null);
  assert.equal(`${dayText(now)} ${timeText(now)}`, "02/01 12:00");
});
