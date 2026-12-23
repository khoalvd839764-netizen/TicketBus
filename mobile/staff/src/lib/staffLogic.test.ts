import assert from "node:assert/strict";
import test from "node:test";
import { ApiError } from "@ticketbus/api-client";
import {
  affectedShiftsForRange,
  canReopenTicket,
  canWithdrawAbsence,
  formatStaffError,
  PAYROLL_DISCLAIMER,
  roleLabel,
} from "./staffLogic";

test("roleLabel doi theo vai tro ca", () => {
  assert.equal(roleLabel("CASHIER", null), "Thu ngân");
  assert.equal(roleLabel("CREW", "DRIVER"), "Nhân viên xe, tài xế");
  assert.equal(roleLabel("CREW", "ATTENDANT"), "Nhân viên xe, tiếp viên");
});

test("chi rut duoc don nghi dang cho duyet", () => {
  assert.equal(canWithdrawAbsence("PENDING"), true);
  assert.equal(canWithdrawAbsence("APPROVED"), false);
  assert.equal(canWithdrawAbsence("REJECTED"), false);
  assert.equal(canWithdrawAbsence("EXPIRED"), false);
});

test("mo lai bao loi chi trong 24 gio tu luc RESOLVED", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  assert.equal(canReopenTicket({ status: "RESOLVED", resolved_at: "2026-12-22T15:00:00Z" }, now), true);
  assert.equal(canReopenTicket({ status: "RESOLVED", resolved_at: "2026-12-21T15:00:00Z" }, now), false);
  assert.equal(canReopenTicket({ status: "OPEN", resolved_at: null }, now), false);
});

test("tim ca bi anh huong theo khoang ngay xin nghi", () => {
  const shifts = [
    {
      id: "1",
      work_date: "2026-12-25",
      role: "CREW" as const,
      duty: "DRIVER" as const,
      route_ref: "150",
      route_name: "Tuyến 150",
      vehicle_plate: null,
      counter_location: null,
      start_at: "2026-12-25T05:30:00+07:00",
      end_at: "2026-12-25T13:30:00+07:00",
      status: "PUBLISHED",
    },
    {
      id: "2",
      work_date: "2026-12-28",
      role: "CASHIER" as const,
      duty: null,
      route_ref: null,
      route_name: null,
      vehicle_plate: null,
      counter_location: "Quầy A",
      start_at: "2026-12-28T06:00:00+07:00",
      end_at: "2026-12-28T14:00:00+07:00",
      status: "PUBLISHED",
    },
  ];
  assert.equal(affectedShiftsForRange(shifts, "2026-12-24", "2026-12-26").length, 1);
  assert.match(PAYROLL_DISCLAIMER, /Tạm tính/);
});

test("formatStaffError dich ma loi tieng Viet", () => {
  const err = new ApiError({
    type: "about:blank",
    title: "Conflict",
    status: 409,
    detail: "",
    code: "REOPEN_WINDOW_EXPIRED",
  });
  assert.match(formatStaffError(err), /24 giờ/);
});
