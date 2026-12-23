import assert from "node:assert/strict";
import test from "node:test";
import { createExitSignalFeed, EXIT_BANNER_MS, formatExitBanner, ingestExitSignals } from "./exitSignals";

const sig = (id: string, stopName: string | null = "Bến Thành") => ({
  id,
  stop: stopName ? { seq: 3, name: stopName } : null,
  created_at: "2026-12-24T01:00:00Z",
});

test("bo trung theo id va khong keu lai", () => {
  const r1 = ingestExitSignals(createExitSignalFeed(), [sig("s1")], 1000, "Trạm kế");
  assert.equal(r1.shouldBeep, true);
  assert.equal(r1.added, 1);
  assert.equal(formatExitBanner(r1.state.banner!, "Trạm kế"), "1 khách xuống · Bến Thành");

  const r2 = ingestExitSignals(r1.state, [sig("s1")], 5000, "Trạm kế");
  assert.equal(r2.shouldBeep, false);
  assert.equal(r2.added, 0);
  assert.equal(r2.state.banner?.count, 1);
});

test("nhieu khach trong 3 giay thi keu mot lan va cong so nguoi", () => {
  const r1 = ingestExitSignals(createExitSignalFeed(), [sig("s1", "Trạm 3")], 1000, "Trạm kế");
  const r2 = ingestExitSignals(r1.state, [sig("s1", "Trạm 3"), sig("s2", "Trạm 4")], 2500, "Trạm kế");
  assert.equal(r1.shouldBeep, true);
  assert.equal(r2.shouldBeep, false);
  assert.equal(r2.state.banner?.count, 2);
  assert.equal(formatExitBanner(r2.state.banner!, "Trạm kế"), "2 khách xuống · Trạm 4");
});

test("sau 3 giay keu lai; thieu tram thi dung tram ke; het 8 giay thi an", () => {
  const r1 = ingestExitSignals(createExitSignalFeed(), [sig("s1", null)], 1000, "Trạm kế");
  assert.equal(formatExitBanner(r1.state.banner!, "Trạm kế"), "1 khách xuống · Trạm kế");

  const r2 = ingestExitSignals(r1.state, [sig("s1", null), sig("s2", "Trạm 5")], 4500, "Trạm kế");
  assert.equal(r2.shouldBeep, true);
  assert.equal(r2.state.banner?.count, 2);

  const r3 = ingestExitSignals(r2.state, [], 4500 + EXIT_BANNER_MS + 1, "Trạm kế");
  assert.equal(r3.state.banner, null);
});
