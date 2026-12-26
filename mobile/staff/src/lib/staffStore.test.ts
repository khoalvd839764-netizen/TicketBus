import assert from "node:assert/strict";
import test from "node:test";
import { createStaffStore, userFromSession, type TextFiles } from "./staffStore";

function memoryFiles(): TextFiles & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    read: async (n) => data.get(n) ?? null,
    write: async (n, c) => void data.set(n, c),
    remove: async (n) => void data.delete(n),
    list: async () => [...data.keys()],
  };
}

test("thong tin dang nhap doc tu truong session", () => {
  const user = userFromSession(
    { user_id: "u1", full_name: "Nguyễn Văn G", company_id: "c1", roles: [{ role: "CREW" }] },
    "taixe.027",
  );
  assert.equal(user.full_name, "Nguyễn Văn G");
  assert.equal(user.id, "u1");
  assert.deepEqual(user.roles, ["CREW"]);
});

test("lich gan voi nguoi dung va bi xoa khi dang xuat", async () => {
  const files = memoryFiles();
  const store = createStaffStore(files);
  await store.saveWeeks("u1", { "2026-12-21": { updatedAt: "x", items: [] } });
  assert.deepEqual(Object.keys(await store.loadWeeks("u1")), ["2026-12-21"]);
  assert.deepEqual(await store.loadWeeks("u2"), {});
  await store.saveUser(userFromSession({ user_id: "u1", full_name: null, company_id: null, roles: [] }, "a"));
  await store.clearUserData();
  assert.equal(await store.loadUser(), null);
  assert.deepEqual(await store.loadWeeks("u1"), {});
});

test("xac nhan don vi hoi mot lan theo nguoi va don vi, dang xuat khong mat", async () => {
  const store = createStaffStore(memoryFiles());
  assert.equal(await store.isUnitConfirmed("u1", "c1"), false);
  await store.confirmUnit("u1", "c1");
  await store.clearUserData();
  assert.equal(await store.isUnitConfirmed("u1", "c1"), true);
  assert.equal(await store.isUnitConfirmed("u1", "c2"), false);
  assert.equal(await store.isUnitConfirmed("u2", "c1"), false);
});

test("tep hong thi coi nhu khong co", async () => {
  const files = memoryFiles();
  files.data.set("staff_user.json", "{hong");
  assert.equal(await createStaffStore(files).loadUser(), null);
});
