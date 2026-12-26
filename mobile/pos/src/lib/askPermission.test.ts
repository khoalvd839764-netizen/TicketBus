import assert from "node:assert/strict";
import test from "node:test";
import { askIfNeeded, askPermission } from "./askPermission";

test("hai lan xin quyen khong bao gio mo cung luc, lan truoc hong van hoi lan sau", async () => {
  let open = 0;
  let most = 0;
  const dialog = (fail = false) => async () => {
    open += 1;
    most = Math.max(most, open);
    await new Promise((r) => setTimeout(r, 5));
    open -= 1;
    if (fail) throw new Error("dong hop thoai");
    return "granted";
  };
  const first = askPermission(dialog(true)).catch(() => "loi");
  const second = askPermission(dialog());
  assert.deepEqual([await first, await second], ["loi", "granted"]);
  assert.equal(most, 1);
});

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
