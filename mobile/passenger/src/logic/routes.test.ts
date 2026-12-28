import assert from "node:assert/strict";
import test from "node:test";
import { filterRoutes, haversineM, matchedStopOf, nearestStopOf, routeChangeNotices, sortRoutesByNearest } from "./routes";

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

test("tìm theo tên trạm không dấu và xếp sau tuyến khớp số/tên", () => {
  const stops = {
    a: [{ name: "Bệnh viện Chợ Rẫy", lat: 10.75, lng: 106.66 }],
    b: [{ name: "Cầu Sài Gòn", lat: 10.79, lng: 106.72 }],
    c: [{ name: "Ngã tư Thủ Đức", lat: 10.84, lng: 106.77 }],
  };
  const found = filterRoutes(
    [
      { id: "a", ref: "143", name: "Bến xe Chợ Lớn - Bình Hưng Hòa" },
      { id: "b", ref: "43", name: "Bến xe Miền Đông - Phà Cát Lái" },
      { id: "c", ref: "08", name: "Bến xe Quận 8 - Chợ Rẫy" },
    ],
    "cho ray",
    null,
    stops,
  );
  assert.deepEqual(
    found.map((r) => r.id),
    ["c", "a"],
  );
  assert.equal(matchedStopOf(found[0], stops.c, "cho ray"), null);
  assert.equal(matchedStopOf(found[1], stops.a, "cho ray")?.name, "Bệnh viện Chợ Rẫy");
  assert.equal(matchedStopOf({ ref: "08", name: "Tuyến tám" }, stops.c, "8"), null);
});

test("tìm trạm gần nhất và sắp xếp tuyến theo khoảng cách", () => {
  const user = { lat: 10.77, lng: 106.69 };
  const near = { name: "Trạm Gần", lat: 10.771, lng: 106.691 };
  const far = { name: "Trạm Xa", lat: 10.8, lng: 106.75 };
  assert.ok(haversineM(user, near) < haversineM(user, far));
  assert.equal(nearestStopOf([far, near], user)?.stop.name, "Trạm Gần");
  assert.equal(nearestStopOf([], user), null);

  const sorted = sortRoutesByNearest(
    [{ id: "far" }, { id: "unknown" }, { id: "near" }],
    { far: { distanceM: 1200 }, near: { distanceM: 150 } },
  );
  assert.deepEqual(
    sorted.map((x) => x.id),
    ["near", "far", "unknown"],
  );
});

test("lọc thông báo thay đổi tuyến/giá theo route_id, route_ref hoặc số tuyến", () => {
  const notices = [
    { id: "1", kind: "FARE_CHANGE", title: "Đổi giá", body: "Tuyến 150: đổi giá vé.", data: null },
    { id: "2", kind: "ROUTE_CHANGE", title: "Đổi lộ trình", body: "Tuyến 15: tạm đổi trạm.", data: null },
    { id: "3", kind: "ROUTE_CHANGE", title: "Thông báo chung", body: "Cập nhật tuyến.", data: { route_id: "r15" } },
    { id: "4", kind: "INFO", title: "Tuyến 15", body: "Tin khác.", data: null },
  ];
  assert.deepEqual(
    routeChangeNotices(notices, { id: "r15", ref: "15" }).map((n) => n.id),
    ["2", "3"],
  );
  assert.deepEqual(
    routeChangeNotices(notices, { id: "r150", ref: "150" }).map((n) => n.id),
    ["1"],
  );
});
