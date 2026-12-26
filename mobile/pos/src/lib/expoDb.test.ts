import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fakeExpoDatabase } from "./testDb";

const file = join(mkdtempSync(join(tmpdir(), "tb-db-")), "pos.db");

async function open() {
  const path = require.resolve("expo-sqlite");
  require.cache[path] = { id: path, filename: path, loaded: true, exports: { openDatabaseAsync: async () => fakeExpoDatabase(file) } } as never;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- nạp sau khi đã thay expo-sqlite bằng lớp giả
  const { openExpoSqliteDb } = require("./expoDb") as typeof import("./expoDb");
  return openExpoSqliteDb("x");
}

test("giao dịch của expoDb quay lui thật khi lỗi giữa chừng", async () => {
  const db = await open();
  await db.exec("CREATE TABLE t (k TEXT)");
  await assert.rejects(() =>
    db.transaction(async (tx) => {
      await (tx ?? db).run("INSERT INTO t VALUES ('a')");
      throw new Error("tắt app");
    }),
  );
  assert.equal(await db.get("SELECT * FROM t"), null);
});

test("lệnh bên ngoài không lọt vào giao dịch đang chạy", async () => {
  const db = await open();
  await db.exec("CREATE TABLE u (k TEXT)");
  const failed = db.transaction(async (tx) => {
    await tx.run("INSERT INTO u VALUES ('trong')");
    await new Promise((r) => setTimeout(r, 10));
    throw new Error("x");
  });
  const outside = db.run("INSERT INTO u VALUES ('ngoài')");
  await assert.rejects(() => failed);
  await outside;
  assert.deepEqual((await db.all<{ k: string }>("SELECT k FROM u")).map((r) => r.k), ["ngoài"]);
});
