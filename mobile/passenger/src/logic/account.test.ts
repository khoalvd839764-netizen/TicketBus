import assert from "node:assert/strict";
import { test } from "node:test";
import type { PassengerPass } from "@ticketbus/api-client";
import {
  concessionBenefit,
  concessionExpiryNotice,
  concessionTerm,
  currentPass,
  dateLabel,
  daysLeft,
  displayNameError,
  ekycAlert,
  ekycIntro,
  ekycStatusLabel,
  isNameLockedByEkyc,
  passSummary,
  validateDisplayName,
} from "./account";

const NOW = Date.parse("2026-12-24T23:30:00+07:00");
const rules = { student_percent: 50, elderly_min_age: 60, elderly_fare: 0 };
const pass = (over: Partial<PassengerPass>): PassengerPass => ({
  id: "p", kind: "MONTH_ROUTE", price: 1, status: "ACTIVE", purchased_at: "2026-12-01T00:00:00+07:00",
  activated_at: null, activate_before: "2027-01-10T23:59:00+07:00", valid_until: null, cancelled_at: null,
  fare_group_id: null, route_ids: [], route_refs: [], ...over,
});

test("ngày và số ngày còn lại tính theo giờ Việt Nam", () => {
  assert.equal(dateLabel("2027-09-30"), "30/09/2027");
  assert.equal(dateLabel("2026-10-04T18:00:00Z"), "05/10/2026");
  assert.equal(daysLeft("2026-12-24", NOW), 0);
  assert.equal(daysLeft("2027-01-05", NOW), 12);
});

test("mức ưu đãi và hạn", () => {
  assert.equal(concessionBenefit("STUDENT", rules), "Giảm 50% giá vé lượt");
  assert.equal(concessionBenefit("ELDERLY", rules), "Miễn vé");
  assert.equal(concessionBenefit("ELDERLY", { ...rules, elderly_fare: 3000 }), "Đồng giá 3.000đ mỗi lượt");
  assert.equal(concessionTerm(null), "không thời hạn");
});

test("thẻ vé kỳ chọn vé đang chạy, bỏ vé hết hạn", () => {
  const idle = pass({ id: "idle", status: "NOT_ACTIVATED" });
  const active = pass({ id: "on", valid_until: "2027-01-05T23:59:00+07:00" });
  assert.equal(currentPass([idle, active])?.id, "on");
  assert.equal(currentPass([pass({ status: "EXPIRED" })]), undefined);
  assert.deepEqual(passSummary(active, "08", NOW), { title: "Vé tháng tuyến 08", note: "Còn 12 ngày" });
  assert.equal(passSummary(idle, undefined, NOW).note, "Chưa dùng, kích hoạt trước 10/01/2027");
});

test("cảnh báo ưu đãi sắp hết hạn hoặc đã hết hạn", () => {
  assert.equal(concessionExpiryNotice(null, NOW), null);
  assert.equal(concessionExpiryNotice("2027-03-01", NOW), null);
  assert.equal(concessionExpiryNotice("2027-01-23", NOW), "Ưu đãi sắp hết hạn (còn 30 ngày, đến 23/01/2027).");
  assert.match(concessionExpiryNotice("2026-12-23", NOW) ?? "", /đã hết hạn từ 23\/12\/2026/);
});

test("trạng thái xác thực danh tính", () => {
  assert.equal(ekycStatusLabel({ ekyc_verified: false, ekyc_status: "PENDING_REVIEW" }), "Chờ duyệt");
  assert.equal(ekycStatusLabel({ ekyc_verified: false, ekyc_status: "REVOKED" }), "Bị thu hồi");
  assert.equal(ekycStatusLabel({ ekyc_verified: true }), "Đã xác thực");
  assert.equal(ekycStatusLabel({ ekyc_verified: false }), "Chưa xác thực");
});

test("bị thu hồi thì Trang chủ nhắc kèm lý do, màn xác minh mở sẵn biểu mẫu", () => {
  const revoked = { ekyc_verified: false, ekyc_status: "REVOKED" as const, ekyc_revoked_reason: "Ảnh bị mờ." };
  assert.deepEqual(ekycAlert(revoked), { title: "Cần xác minh lại danh tính", message: "Ảnh bị mờ. Chạm để bổ sung." });
  assert.equal(ekycAlert({ ...revoked, ekyc_revoked_reason: null })?.message, "Chạm để bổ sung.");
  assert.equal(ekycIntro(revoked).open, true);
  for (const ok of [{ ekyc_verified: false, ekyc_status: "PENDING_REVIEW" as const }, { ekyc_verified: true, ekyc_status: "APPROVED" as const }]) {
    assert.equal(ekycAlert(ok), null);
    assert.equal(ekycIntro(ok).open, false);
  }
  assert.equal(ekycAlert({ ekyc_verified: false }), null);
  assert.equal(ekycIntro({ ekyc_verified: false }).open, true);
});

test("sửa họ tên: kiểm hợp lệ, khóa khi đã eKYC, giải thích NAME_LOCKED_BY_EKYC", () => {
  assert.equal(isNameLockedByEkyc({ ekyc_verified: false }), false);
  assert.equal(isNameLockedByEkyc({ ekyc_verified: false, ekyc_status: "PENDING_REVIEW" }), false);
  assert.equal(isNameLockedByEkyc({ ekyc_verified: false, ekyc_status: "REVOKED" }), false);
  assert.equal(isNameLockedByEkyc({ ekyc_verified: true }), true);
  assert.equal(isNameLockedByEkyc({ ekyc_verified: false, ekyc_status: "APPROVED" }), true);
  assert.equal(validateDisplayName("   "), "Vui lòng nhập họ tên.");
  assert.equal(validateDisplayName("A"), "Họ tên phải có ít nhất 2 ký tự.");
  assert.equal(validateDisplayName("A".repeat(101)), "Họ tên tối đa 100 ký tự.");
  assert.equal(validateDisplayName("Nguyễn Văn A"), null);
  assert.match(displayNameError("NAME_LOCKED_BY_EKYC", "fallback"), /định danh CCCD/);
  assert.equal(displayNameError("VALIDATION_ERROR", "Lỗi khác"), "Lỗi khác");
});
