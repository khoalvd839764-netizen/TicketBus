import assert from "node:assert/strict";
import test from "node:test";
import { askIfNeeded } from "./permission";

test("da co quyen thi khong xin lai; chua co thi xin", async () => {
  let asked = 0;
  const ask = async () => {
    asked += 1;
    return { granted: true };
  };
  assert.equal((await askIfNeeded(async () => ({ granted: true }), ask)).granted, true);
  assert.equal(asked, 0);
  assert.equal((await askIfNeeded(async () => ({ granted: false }), ask)).granted, true);
  assert.equal(asked, 1);
});
