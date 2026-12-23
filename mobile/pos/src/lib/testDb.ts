/** Chỉ dùng cho test: lớp giả expo-sqlite dựng trên node:sqlite, đúng ngữ nghĩa nhiều kết nối. */
import { DatabaseSync } from "node:sqlite";
import { createSqliteDb, migrateDb, type SqliteConnection, type SqliteDb } from "./db";

export function fakeExpoDatabase(path: string) {
  const raw = new DatabaseSync(path);
  const wrap = (c: DatabaseSync): SqliteConnection => ({
    async execAsync(sql) {
      c.exec(sql);
    },
    async runAsync(sql, params) {
      return { changes: Number(c.prepare(sql).run(...params).changes) };
    },
    async getFirstAsync<T>(sql: string, params: never[]) {
      return (c.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async getAllAsync<T>(sql: string, params: never[]) {
      return c.prepare(sql).all(...params) as T[];
    },
  });
  return {
    raw,
    ...wrap(raw),
    /** Như expo-sqlite thật: giao dịch mở trên MỘT KẾT NỐI KHÁC, chỉ lệnh chạy trên txn mới nằm trong đó. */
    async withExclusiveTransactionAsync(task: (txn: SqliteConnection) => Promise<void>) {
      const other = new DatabaseSync(path);
      try {
        other.exec("BEGIN");
        await task(wrap(other));
        other.exec("COMMIT");
      } catch (err) {
        other.exec("ROLLBACK");
        throw err;
      } finally {
        other.close();
      }
    },
  };
}

export async function testDb(path = ":memory:"): Promise<SqliteDb> {
  const db = createSqliteDb(fakeExpoDatabase(path));
  await migrateDb(db);
  return db;
}
