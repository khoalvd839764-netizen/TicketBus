import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createAimer, FRAME } from "./aim";

const view = { width: 360, height: 640 };
const image = { width: 640, height: 360 }; // dựng đứng: 360x640, trùng khung xem
const at = (value: string | undefined, x: number, y: number) => ({
  value,
  corners: [{ x: x - 20, y: y - 20 }, { x: x + 20, y: y - 20 }, { x: x + 20, y: y + 20 }, { x: x - 20, y: y + 20 }],
});
const mid = { x: 180, y: (FRAME.top + view.height - FRAME.bottom) / 2 };
const aim = () => createAimer();

test("chỉ đọc mã có tâm trong khung ngắm", () => {
  assert.equal(aim()([at("a", 10, mid.y)], image, view, true, 0).value, null);
  assert.equal(aim()([at("a", mid.x, 620)], image, view, true, 0).value, null);
  const one = aim()([at("ngoài", 10, 10), at("a", mid.x, mid.y)], image, view, true, 0);
  assert.equal(one.value, "a");
  assert.equal(one.corners?.length, 4);
});

test("hai mã khác nhau trong khung thì không đọc; cùng giá trị là một mã", () => {
  const two = aim()([at("a", 120, mid.y), at("b", 240, mid.y)], image, view, true, 0);
  assert.deepEqual([two.value, two.many, two.corners], [null, true, null]);
  assert.equal(aim()([at("a", mid.x, mid.y), at("a", 240, mid.y)], image, view, true, 0).value, "a");
});

test("không có tọa độ: một mã thì đọc, nhiều mã thì không", () => {
  assert.equal(aim()([{ value: "a" }], image, view, true, 0).value, "a");
  assert.equal(aim()([{ value: "a" }, { value: "b" }], image, view, true, 0).many, true);
  assert.equal(aim()([at("a", mid.x, mid.y), { value: "b" }], image, view, true, 0).many, true);
});

test("khung hình sau chỉ còn thấy một mã thì chưa đọc ngay, chữ nhắc không nhấp nháy", () => {
  const next = aim();
  next([at("a", 120, mid.y), at("b", 240, mid.y)], image, view, true, 1000);
  const flicker = next([at("b", 240, mid.y)], image, view, true, 1100);
  assert.deepEqual([flicker.value, flicker.many], [null, true]);
  assert.equal(next([at("b", mid.x, mid.y)], image, view, true, 2500).value, "b");
});

test("mã lệch khỏi tâm thì không đọc: mã bên cạnh có thể đang mờ nên không được báo", () => {
  const off = aim()([at("a", 120, mid.y)], image, view, true, 0);
  assert.deepEqual([off.value, off.corners, off.off, off.many], [null, null, true, false]);
  assert.equal(aim()([at("a", mid.x + 15, mid.y)], image, view, true, 0).value, "a");
});

test("mã vé lệch tâm chút ít vẫn đọc", () => {
  assert.equal(aim()([at("a", mid.x + 40, mid.y)], image, view, true, 0).value, "a");
  assert.equal(aim()([at("a", mid.x, mid.y + 60)], image, view, true, 0).value, "a");
});

test("CCCD đọc ở mọi chỗ trong khung; hai mã cùng lúc vẫn không đọc", () => {
  const cccd = "079059000123||Khach Thu|05021959|Nam|HCM|01012022";
  assert.equal(aim()([at(cccd, 90, 120)], image, view, true, 0).value, cccd);
  assert.equal(aim()([at(cccd, 10, 10)], image, view, true, 0).value, null);
  assert.equal(aim()([at(cccd, 90, 120), at("ve", mid.x, mid.y)], image, view, true, 0).many, true);
});

test("thư viện camera đã được vá để quét theo độ phân giải của format", () => {
  const file = "node_modules/react-native-vision-camera/android/src/main/java/com/mrousavy/camera/core/CameraSession+Configuration.kt";
  const source = readFileSync(path.resolve(__dirname, "../../../..", file), "utf8");
  assert.ok(source.includes("TicketBus: quet ma theo do phan giai"), "chạy node scripts/patch-vision-camera.mjs");
});
