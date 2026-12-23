import * as SQLite from "expo-sqlite";
import { createSqliteDb, type SqliteConnection, type SqliteDb } from "./db";

/** Adapter dùng expo-sqlite ~15.x trên Android/POS. */
export async function openExpoSqliteDb(name: string = "ticketbus_pos.db"): Promise<SqliteDb> {
  const db = await SQLite.openDatabaseAsync(name);
  return createSqliteDb(db as unknown as SqliteConnection);
}
