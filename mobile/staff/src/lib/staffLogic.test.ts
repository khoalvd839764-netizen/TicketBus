import assert from "node:assert/strict";
import test from "node:test";
import { canReopenTicket, canWithdrawAbsence, isShortNoticeSickAllowed, roleLabel } from "./staffLogic";

test("doi nhan theo vai tro cua ca tren cung mot bo man", () => {
  assert.equal(roleLabel("CASHIER", null), "Thu ngân quầy");
  assert.equal(roleLabel("CREW", "DRIVER"), "Tài xế");
  assert.equal(roleLabel("CREW", "ATTENDANT"), "Tiếp viên");
});

test("don nghi: duoi 24h chi nhan nghi om va gan gap; da duyet khong rut duoc", () => {
  assert.deepEqual(isShortNoticeSickAllowed(5, "PERSONAL"), { allowed: false, urgent: false });
  assert.deepEqual(isShortNoticeSickAllowed(5, "SICK"), { allowed: true, urgent: true });
  assert.deepEqual(isShortNoticeSickAllowed(30, "ANNUAL"), { allowed: true, urgent: false });
  assert.equal(canWithdrawAbsence("PENDING"), true);
  assert.equal(canWithdrawAbsence("APPROVED"), false);
});

test("mo lai yeu cau ho tro chi trong 24h sau khi xu ly", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  assert.equal(canReopenTicket("RESOLVED", "2026-12-23T06:00:00Z", now), true);
  assert.equal(canReopenTicket("RESOLVED", "2026-12-21T06:00:00Z", now), false);
  assert.equal(canReopenTicket("OPEN", "2026-12-23T06:00:00Z", now), false);
});
