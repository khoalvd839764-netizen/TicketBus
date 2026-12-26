import assert from "node:assert/strict";
import test from "node:test";
import { ekycError, schoolYearFor } from "./forms";
import { ageOn, isoBirthDate } from "./forms";

test("nam hoc doi tu thang 9 gio Viet Nam", () => {
  assert.equal(schoolYearFor(Date.parse("2026-12-23T00:00:00Z")), "2026-2027");
  assert.equal(schoolYearFor(Date.parse("2027-08-31T10:00:00Z")), "2026-2027");
  assert.equal(schoolYearFor(Date.parse("2027-08-31T18:00:00Z")), "2027-2028");
});

test("eKYC can 12 so va nam sinh hop le", () => {
  const now = Date.parse("2026-12-23T00:00:00Z");
  assert.ok(ekycError("123456789", "1960", now));
  assert.ok(ekycError("001060000001", "2030", now));
  assert.equal(ekycError("001060000001", "1960", now), null);
});

test("ngay sinh dd/mm/yyyy va tuoi tron", () => {
  assert.equal(isoBirthDate("14/3/2017"), "2017-03-14");
  assert.equal(isoBirthDate("2017-03-14"), "2017-03-14");
  assert.equal(isoBirthDate("30/02/2017"), null);
  assert.equal(isoBirthDate("2017"), null);
  assert.equal(ageOn("2017-03-14", Date.parse("2026-12-23T03:00:00Z")), 9);
  assert.equal(ageOn("2017-12-24", Date.parse("2026-12-23T03:00:00Z")), 8);
});
