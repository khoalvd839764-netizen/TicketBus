import assert from "node:assert/strict";
import test from "node:test";
import { createNfcReader, normalizeUid, waitForCard } from "./nfc";

test("UID cung dang voi may soat ve", () => {
  assert.equal(normalizeUid("04:a1-b2 c3"), "04A1B2C3");
  assert.equal(normalizeUid([4, 161, -78, 195]), "04A1B2C3");
  assert.equal(normalizeUid(undefined), null);
});

function fakeNfc(enabled = true) {
  const log: string[] = [];
  let listener: ((tag: { id: string }) => void) | null = null;
  const manager = {
    isSupported: async () => true,
    isEnabled: async () => enabled,
    start: async () => undefined,
    registerTagEvent: async () => void log.push("on"),
    unregisterTagEvent: async () => void log.push("off"),
    setEventListener: (_: string, l: ((tag: { id: string }) => void) | null) => {
      listener = l;
    },
  };
  return { log, reader: createNfcReader(() => manager), tap: (id: string) => listener?.({ id }) };
}

const tick = (ms = 5) => new Promise((done) => setTimeout(done, ms));

test("het han cho thi tat dau doc va bao", async () => {
  const nfc = fakeNfc();
  const events: string[] = [];
  waitForCard(nfc.reader, { card: (u) => events.push(u), fail: (r) => events.push(r) }, 10);
  await tick(30);
  assert.deepEqual(events, ["timeout"]);
  assert.deepEqual(nfc.log, ["on", "off"]);
});

test("cham the mot lan; huy truoc khi bat xong van tat duoc", async () => {
  const nfc = fakeNfc();
  const events: string[] = [];
  waitForCard(nfc.reader, { card: (u) => events.push(u), fail: (r) => events.push(r) });
  await tick();
  nfc.tap("0a:0b");
  nfc.tap("0c:0d");
  await tick();
  assert.deepEqual(events, ["0A0B"]);

  const cancel = waitForCard(nfc.reader, { card: (u) => events.push(u), fail: (r) => events.push(r) });
  cancel();
  await tick();
  assert.deepEqual(events, ["0A0B"]);
  assert.deepEqual(nfc.log, ["on", "off", "on", "off"]);
});

test("NFC tat thi bao ngay, khong treo", async () => {
  const nfc = fakeNfc(false);
  const events: string[] = [];
  waitForCard(nfc.reader, { card: (u) => events.push(u), fail: (r) => events.push(r) });
  await tick();
  assert.deepEqual(events, ["unavailable"]);
});
