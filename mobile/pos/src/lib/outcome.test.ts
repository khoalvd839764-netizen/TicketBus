import assert from "node:assert/strict";
import test from "node:test";
import { resultDurationMs } from "./outcome";

test("thoi gian hien man ket qua theo mau", () => {
  assert.equal(resultDurationMs("GREEN"), 1200);
  assert.equal(resultDurationMs("YELLOW"), 2500);
  assert.equal(resultDurationMs("RED"), 5000);
});
