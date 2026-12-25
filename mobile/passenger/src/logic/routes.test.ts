import assert from "node:assert/strict";
import test from "node:test";
import { filterRoutes } from "./routes";

const R = [
  { id: "a", ref: "143", name: "Bến xe Chợ Lớn - Bình Hưng Hòa" },
  { id: "b", ref: "43", name: "Bến xe Miền Đông - Phà Cát Lái" },
  { id: "c", ref: "08", name: "Bến xe Quận 8 - Đại học Quốc gia" },
];
const ids = (q: string, on: string | null = null) => filterRoutes(R, q, on).map((r) => r.id);

test("đúng số tuyến lên đầu, số chứa trong tuyến khác xếp sau", () => assert.deepEqual(ids("43"), ["b", "a"]));
test("gõ thiếu số 0 vẫn ra", () => assert.equal(ids("8")[0], "c"));
test("tìm tên không dấu, kể cả chữ đ", () => {
  assert.deepEqual(ids("cat lai"), ["b"]);
  assert.deepEqual(ids("dai hoc"), ["c"]);
});
test("chưa gõ thì tuyến đang chọn lên đầu", () => assert.deepEqual(ids("", "c"), ["c", "a", "b"]));
test("không khớp thì rỗng", () => assert.deepEqual(ids("zzz"), []));
