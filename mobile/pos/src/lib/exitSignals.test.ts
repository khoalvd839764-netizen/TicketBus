import assert from "node:assert/strict";
import test from "node:test";
import {
  createExitSignalFeed,
  createExitSignalMonitor,
  EXIT_BANNER_MS,
  formatExitBanner,
  ingestExitSignals,
  type ExitBannerState,
  type ExitSignalMonitorDeps,
} from "./exitSignals";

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

function monitor(over: Partial<ExitSignalMonitorDeps> = {}) {
  const env = { online: true, showing: false, beeps: 0, banner: null as ExitBannerState | null, items: [sig("s1")] };
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let n = 0;
  const m = createExitSignalMonitor({
    canPoll: () => env.online,
    fetch: async () => env.items,
    fallbackStopName: () => "Trạm kế",
    resultShowing: () => env.showing,
    beep: () => void env.beeps++,
    onBanner: (b) => void (env.banner = b),
    now: () => 1000,
    setTimer: (fn, ms) => {
      timers.set(++n, { fn, ms });
      return n;
    },
    clearTimer: (t) => void timers.delete(t as number),
    ...over,
  });
  return { m, env, timers };
}

test("luot hoi truoc chua xong thi bo luot moi", async () => {
  let calls = 0;
  let done!: () => void;
  const { m } = monitor({
    fetch: () => {
      calls++;
      return new Promise((resolve) => (done = () => resolve([])));
    },
  });
  const first = m.poll();
  await m.poll();
  assert.equal(calls, 1);
  done();
  await first;
  void m.poll();
  assert.equal(calls, 2);
});

test("dai an sau dung 8 giay ke ca khi mat mang", async () => {
  const { m, env, timers } = monitor();
  await m.poll();
  env.online = false;
  await m.poll();
  assert.equal(env.banner?.count, 1);
  assert.equal(timers.size, 1);
  const [timer] = timers.values();
  assert.equal(timer.ms, EXIT_BANNER_MS);
  timer.fn();
  assert.equal(env.banner, null);
});

test("am hoan khi dang hien ket qua phat dung mot lan", async () => {
  const { m, env } = monitor();
  env.showing = true;
  await m.poll();
  assert.equal(env.beeps, 0);
  env.showing = false;
  m.resultClosed();
  m.resultClosed();
  assert.equal(env.beeps, 1);
});

test("doi chuyen: bo dai, hen gio va cau tra loi den muon", async () => {
  const { m, env, timers } = monitor();
  await m.poll();
  m.dispose();
  assert.equal(env.banner, null);
  assert.equal(timers.size, 0);
  let done!: () => void;
  const late = monitor({ fetch: () => new Promise((resolve) => (done = () => resolve([sig("s9")]))) });
  const pending = late.m.poll();
  late.m.dispose();
  done();
  await pending;
  assert.equal(late.env.banner, null);
  assert.equal(late.env.beeps, 0);
});
