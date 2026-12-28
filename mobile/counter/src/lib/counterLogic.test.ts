import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@ticketbus/api-client";
import {
  appendKeypad,
  createQrScanGate,
  DEVICE_SUSPENDED_MESSAGE,
  formatCounterError,
  formatDeviceLabel,
  formatDeviceName,
  IdempotencyTracker,
  isAmbiguousNetworkError,
  isCounterDeviceSuspended,
  isMoneyActionEnabled,
  LOOKUP_REASON_LABELS,
  parseVndInput,
  concessionLabel,
  isUuid,
  schoolYearOptions,
  appendPhoneKey,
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

test("nam hoc tinh tu ngay hien tai, moc 1/10 gio Viet Nam", () => {
  assert.deepEqual(schoolYearOptions(new Date("2026-12-23T03:00:00Z")), ["2026-2027", "2027-2028"]);
  assert.deepEqual(schoolYearOptions(new Date("2027-03-01T03:00:00Z")), ["2026-2027", "2027-2028"]);
  assert.deepEqual(schoolYearOptions(new Date("2027-09-15T03:00:00Z")), ["2027-2028", "2026-2027"]);
  assert.deepEqual(schoolYearOptions(new Date("2027-09-30T18:00:00Z")), ["2027-2028", "2028-2029"]);
});

test("nhan uu dai va ma khieu nai", () => {
  assert.equal(concessionLabel("STUDENT", "2027-09-30"), "HSSV đến 30/9");
  assert.equal(concessionLabel("NONE", null), "Không");
  assert.equal(isUuid("0192f0a1-1111-7222-8333-444455556666"), true);
  assert.equal(isUuid("04A1B2C3"), false);
});

test("ban phim so dien thoai giu so 0 dau", () => {
  assert.equal([..."0987000222"].reduce((cur, k) => appendPhoneKey(cur, k), ""), "0987000222");
  assert.equal(appendPhoneKey("098", "Xóa"), "09");
});

test("QR dong tai quay: chan quet trung, dich ma loi QR va DEVICE_SUSPENDED", () => {
  const gate = createQrScanGate(4000);
  assert.equal(gate("   ", 0), false);
  assert.equal(gate("TB1:ABC 123", 100), true);
  assert.equal(gate("TB1:ABC 123", 2000), false);
  assert.equal(gate("TB1:DEF 456", 2500, true), false);
  assert.equal(gate("TB1:DEF 456", 2600, false), true);
  assert.equal(gate("TB1:ABC 123", 4200), true);

  const mkErr = (status: number, code: string, extra: Record<string, unknown> = {}) =>
    new ApiError({ type: "about:blank", title: code, status, detail: "", code, ...extra });

  assert.match(formatCounterError(mkErr(400, "QR_INVALID")), /không hợp lệ/);
  assert.match(formatCounterError(mkErr(400, "QR_EXPIRED")), /hết hạn/);
  assert.match(formatCounterError(mkErr(400, "DEVICE_CERT_REVOKED")), /thu hồi/);

  const suspended = mkErr(403, "DEVICE_SUSPENDED");
  assert.equal(isCounterDeviceSuspended(suspended), true);
  assert.equal(formatCounterError(suspended), DEVICE_SUSPENDED_MESSAGE);
  const suspendedExt = mkErr(403, "DEVICE_REVOKED", { device_status: "SUSPENDED" });
  assert.equal(isCounterDeviceSuspended(suspendedExt), true);
  assert.equal(formatCounterError(suspendedExt), DEVICE_SUSPENDED_MESSAGE);
  assert.equal(isCounterDeviceSuspended(mkErr(403, "DEVICE_REVOKED")), false);
});

test("SHIFT_ALREADY_OPEN huong dan cach xu ly va formatDeviceName khong lap chu May", () => {
  const alreadyOpen = new ApiError({
    type: "about:blank",
    title: "Conflict",
    status: 409,
    detail: "",
    code: "SHIFT_ALREADY_OPEN",
  });
  assert.equal(
    formatCounterError(alreadyOpen),
    "Bạn còn một ca chưa kết ở máy khác. Kết ca trên máy đó, hoặc nhờ Quản lý đơn vị đóng ca.",
  );
  assert.equal(formatDeviceName("Máy quầy"), "Máy quầy");
  assert.equal(formatDeviceName("quầy 1"), "Máy quầy 1");
  assert.equal(formatDeviceName(null), "Máy quầy");
  assert.equal(
    formatDeviceLabel({ name: "Máy quầy", company_name: "Xe buýt ABC" }),
    "Máy quầy, Xe buýt ABC",
  );
  assert.equal(formatDeviceLabel(null), "Máy quầy chưa gắn đơn vị");
});
