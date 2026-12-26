import assert from "node:assert/strict";
import test from "node:test";
import { createNfcReader } from "./nfc";

function fake(over: { supported?: boolean; enabled?: boolean } = {}) {
  const log: string[] = [];
  let listener: ((tag: { id?: string }) => void) | null = null;
  const mgr = {
    isSupported: async () => over.supported ?? true,
    isEnabled: async () => over.enabled ?? true,
    start: async () => void log.push("start"),
    registerTagEvent: async () => void log.push("on"),
    unregisterTagEvent: async () => void log.push("off"),
    setEventListener: (_: string, fn: typeof listener) => void (listener = fn),
  };
  return { log, mgr, tap: (id: string) => listener?.({ id }) };
}

test("máy có NFC: chạm thẻ trả mã, rời màn thì dừng nghe", async () => {
  const f = fake();
  const reader = createNfcReader(() => f.mgr);
  const got: string[] = [];
  await reader.start((uid) => got.push(uid));
  f.tap("04:a1:b2");
  await reader.stop();
  f.tap("ff");
  assert.deepEqual(got, ["04A1B2"]);
  assert.deepEqual(f.log, ["start", "on", "off"]);
});

test("không có NFC hoặc đang tắt NFC: không nghe, không lỗi", async () => {
  for (const f of [fake({ supported: false }), fake({ enabled: false })]) {
    const reader = createNfcReader(() => f.mgr);
    await reader.start(() => assert.fail());
    await reader.stop();
    assert.ok(!f.log.includes("on"));
  }
  await createNfcReader(() => null).start(() => assert.fail());
});

test("rời màn trước khi kịp bật xong thì vẫn tắt", async () => {
  const f = fake();
  const reader = createNfcReader(() => f.mgr);
  const starting = reader.start(() => assert.fail());
  const stopping = reader.stop();
  await Promise.all([starting, stopping]);
  f.tap("aa");
  assert.equal(f.log.filter((l) => l === "on").length, f.log.filter((l) => l === "off").length);
});
