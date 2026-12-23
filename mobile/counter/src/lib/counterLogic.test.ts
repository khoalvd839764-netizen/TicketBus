import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@ticketbus/api-client";
import {
  appendKeypad,
  formatCounterError,
  IdempotencyTracker,
  isAmbiguousNetworkError,
  isMoneyActionEnabled,
  LOOKUP_REASON_LABELS,
  parseVndInput,
} from "./counterLogic";

test("IdempotencyTracker: giu nguyen key khi retry cung noi dung, doi noi dung tao key moi", () => {
  let seq = 0;
  const tracker = new IdempotencyTracker(() => `key-${++seq}`);
  const k1 = tracker.getOrCreate("topup:u1:50000");
  const k1Retry = tracker.getOrCreate("topup:u1:50000");
  assert.equal(k1, "key-1");
  assert.equal(k1Retry, "key-1");

  const k2 = tracker.getOrCreate("topup:u1:100000");
  assert.equal(k2, "key-2");

  tracker.clear();
  const k3 = tracker.getOrCreate("topup:u1:100000");
  assert.equal(k3, "key-3");
});

test("mat mang hoac chua mo ca hoac dang gui deu khoa moi nut tien", () => {
  assert.equal(isMoneyActionEnabled(false, true, false), false);
  assert.equal(isMoneyActionEnabled(true, false, false), false);
  assert.equal(isMoneyActionEnabled(true, true, true), false);
  assert.equal(isMoneyActionEnabled(true, true, false), true);
  assert.equal(LOOKUP_REASON_LABELS.COMPLAINT, "Khiếu nại");
});

test("formatCounterError dich ma loi tieng Viet va nhan dien loi mo ho mang", () => {
  const netErr = new ApiError({
    type: "about:blank",
    title: "Timeout",
    status: 0,
    detail: "",
    code: "TIMEOUT_ERROR",
  });
  assert.equal(isAmbiguousNetworkError(netErr), true);
  assert.match(formatCounterError(netErr), /Hết thời gian|Mất kết nối/);

  const selfErr = new ApiError({
    type: "about:blank",
    title: "Forbidden",
    status: 403,
    detail: "Không được thao tác trên ví hoặc thẻ của chính mình.",
    code: "SELF_ACTION_FORBIDDEN",
  });
  assert.equal(isAmbiguousNetworkError(selfErr), false);
  assert.match(formatCounterError(selfErr), /chính mình/);
});

test("keypad nhap so tien xu ly 000 va xoa", () => {
  assert.equal(appendKeypad("", "5"), "5");
  assert.equal(appendKeypad("5", "000"), "5000");
  assert.equal(appendKeypad("5000", "Xóa"), "500");
  assert.equal(parseVndInput("50.000đ"), 50000);
});
