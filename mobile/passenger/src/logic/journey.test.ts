import assert from "node:assert/strict";
import test from "node:test";
import { createLatest, EMPTY_FIELD, formatDistance, pickInField, placeQuery, typeInField } from "./journey";

const cho = { name: "Chợ Bến Thành", point: { lat: 10.7725, lng: 106.698 } };

test("chi tim khi nguoi dung go, chon diem thi khong tim lai", () => {
  const typed = typeInField(EMPTY_FIELD, "cho");
  assert.equal(placeQuery(typed), "cho");
  assert.equal(placeQuery(typeInField(EMPTY_FIELD, " c ")), null);
  for (const name of [cho.name, "Vị trí hiện tại", "10.7725, 106.6980"]) {
    const picked = pickInField({ ...cho, name });
    assert.equal(placeQuery(picked), null);
    assert.equal(placeQuery(typeInField(picked, name)), null);
  }
});

test("go khac di thi bo diem da chon", () => {
  const next = typeInField(pickInField(cho), "Chợ Bến Thàn");
  assert.equal(next.picked, null);
  assert.equal(placeQuery(next), "Chợ Bến Thàn");
});

test("chi nhan cau tra loi cua lan tim moi nhat", () => {
  const latest = createLatest();
  const first = latest.next();
  const second = latest.next();
  assert.deepEqual([first(), second()], [false, true]);
  latest.cancel();
  assert.equal(second(), false);
});

test("khoang cach tu 1000 m hien bang km", () => {
  assert.deepEqual([999, 999.6, 1000, 4250].map(formatDistance), ["999 m", "1,0 km", "1,0 km", "4,3 km"]);
});
