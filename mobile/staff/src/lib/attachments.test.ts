import assert from "node:assert/strict";
import { test } from "node:test";
import { fitWithin, isPickerCacheUri } from "./attachments";

test("fitWithin: thu cạnh dài về 1600, giữ tỉ lệ, không phóng to", () => {
  assert.deepEqual(fitWithin(4000, 3000), { width: 1600 });
  assert.deepEqual(fitWithin(3000, 4000), { height: 1600 });
  assert.equal(fitWithin(1600, 1200), null);
  assert.equal(fitWithin(800, 600), null);
  assert.equal(fitWithin(0, 0), null);
});

test("isPickerCacheUri: chỉ nhận bản tạm ImagePicker trong cache, không đụng ảnh gốc", () => {
  const cache = "file:///data/user/0/vn.ticketbus.staff/cache/";
  assert.equal(isPickerCacheUri(`${cache}ImagePicker/abc.jpg`, cache), true);
  assert.equal(isPickerCacheUri(`${cache}ImagePicker/abc.png`, cache.slice(0, -1)), true);
  assert.equal(isPickerCacheUri(`${cache}other.jpg`, cache), false);
  assert.equal(isPickerCacheUri("content://media/external/images/media/42", cache), false);
  assert.equal(isPickerCacheUri("file:///storage/emulated/0/DCIM/Camera/IMG_1.jpg", cache), false);
  assert.equal(isPickerCacheUri("ph://ABC-123", cache), false);
  assert.equal(isPickerCacheUri(`${cache}ImagePicker/abc.jpg`, null), false);
});
