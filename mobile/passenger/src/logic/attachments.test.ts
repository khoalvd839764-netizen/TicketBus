import assert from "node:assert/strict";
import { test } from "node:test";
import {
  base64ByteSize,
  fitWithin,
  formatByteSize,
  isPickerCacheUri,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_COUNT,
  totalAttachmentBytes,
  validateAttachments,
} from "./attachments";

test("giới hạn ảnh đính kèm: số lượng, từng ảnh, tổng dung lượng", () => {
  assert.equal(validateAttachments([]), null);
  assert.equal(validateAttachments([{ byteSize: 1024 }], 2048), null);
  assert.equal(validateAttachments(Array.from({ length: MAX_ATTACHMENT_COUNT }, () => ({ byteSize: 100 })), 100), "Tối đa 5 ảnh mỗi lần gửi.");
  assert.equal(validateAttachments([], MAX_ATTACHMENT_BYTES + 1), "Mỗi ảnh tối đa 5 MB.");
  assert.equal(
    validateAttachments([{ byteSize: 4 * 1024 * 1024 }], 3 * 1024 * 1024 + 1),
    "Tổng dung lượng ảnh tối đa 7 MB mỗi lần gửi.",
  );
  assert.equal(
    validateAttachments([{ byteSize: 4 * 1024 * 1024 }, { byteSize: 4 * 1024 * 1024 }]),
    "Tổng dung lượng ảnh tối đa 7 MB mỗi lần gửi.",
  );
  assert.equal(validateAttachments([{ byteSize: 0 }], 0), "Ảnh không hợp lệ hoặc trống.");
});

test("ước lượng kích thước base64 và hiển thị dung lượng", () => {
  assert.equal(base64ByteSize("AA=="), 1);
  assert.equal(base64ByteSize("data:image/jpeg;base64,AQI="), 2);
  assert.equal(base64ByteSize("AQID"), 3);
  assert.equal(totalAttachmentBytes([{ byteSize: 1024 }, { byteSize: 2048 }]), 3072);
  assert.equal(formatByteSize(512), "512 B");
  assert.equal(formatByteSize(2048), "2 KB");
  assert.equal(formatByteSize(1.5 * 1024 * 1024), "1,5 MB");
});

test("fitWithin: thu cạnh dài về 1600, giữ tỉ lệ, không phóng to", () => {
  assert.deepEqual(fitWithin(4000, 3000), { width: 1600 });
  assert.deepEqual(fitWithin(3000, 4000), { height: 1600 });
  assert.equal(fitWithin(1600, 1200), null);
  assert.equal(fitWithin(800, 600), null);
  assert.equal(fitWithin(0, 0), null);
});

test("isPickerCacheUri: chỉ nhận bản tạm ImagePicker trong cache, không đụng ảnh gốc", () => {
  const cache = "file:///data/user/0/vn.ticketbus.passenger/cache/";
  assert.equal(isPickerCacheUri(`${cache}ImagePicker/abc.jpg`, cache), true);
  assert.equal(isPickerCacheUri(`${cache}ImagePicker/abc.png`, cache.slice(0, -1)), true);
  assert.equal(isPickerCacheUri(`${cache}other.jpg`, cache), false);
  assert.equal(isPickerCacheUri("content://media/external/images/media/42", cache), false);
  assert.equal(isPickerCacheUri("file:///storage/emulated/0/DCIM/Camera/IMG_1.jpg", cache), false);
  assert.equal(isPickerCacheUri("ph://ABC-123", cache), false);
  assert.equal(isPickerCacheUri(`${cache}ImagePicker/abc.jpg`, null), false);
});
