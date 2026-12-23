import type { ExitReaderScheduleItem, ExitReaderSyncResult } from "@ticketbus/api-client";
import type { SqliteConnection } from "./db";
import type { SignedExitEvent } from "./exitReader";

export interface QueuedExitRow extends SignedExitEvent {
  status: "PENDING" | "REJECTED";
  reject_code: string | null;
  created_at: string;
}

export interface ExitReaderChainState {
  lastSeq: number;
  lastHmacHex: string | null;
}

export async function initExitReaderSchema(db: SqliteConnection): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS exit_reader_queue (
      event_id TEXT PRIMARY KEY,
      device_seq INTEGER NOT NULL,
      method TEXT NOT NULL,
      card_uid TEXT,
      qr_token TEXT,
      stop_seq INTEGER NOT NULL,
      scanned_at TEXT NOT NULL,
      lat REAL,
      lng REAL,
      prev_hmac_hex TEXT,
      hmac_hex TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      reject_code TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exit_reader_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export async function getExitMeta(db: SqliteConnection, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM exit_reader_meta WHERE key = ?",
    [key],
  );
  return row?.value ?? null;
}

export async function setExitMeta(db: SqliteConnection, key: string, value: string): Promise<void> {
  await db.runAsync(
    "INSERT INTO exit_reader_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [key, value],
  );
}

export async function loadExitChainState(db: SqliteConnection): Promise<ExitReaderChainState> {
  const [seqRaw, hmacRaw] = await Promise.all([
    getExitMeta(db, "last_seq"),
    getExitMeta(db, "last_hmac_hex"),
  ]);
  return {
    lastSeq: seqRaw ? Number(seqRaw) : 0,
    lastHmacHex: hmacRaw || null,
  };
}

export async function saveExitChainState(db: SqliteConnection, state: ExitReaderChainState): Promise<void> {
  await setExitMeta(db, "last_seq", String(state.lastSeq));
  await setExitMeta(db, "last_hmac_hex", state.lastHmacHex ?? "");
}

export async function enqueueExitEvent(db: SqliteConnection, evt: SignedExitEvent): Promise<void> {
  await db.runAsync(
    `INSERT OR IGNORE INTO exit_reader_queue (
      event_id, device_seq, method, card_uid, qr_token, stop_seq,
      scanned_at, lat, lng, prev_hmac_hex, hmac_hex, status, reject_code, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', NULL, ?)`,
    [
      evt.event_id,
      evt.device_seq,
      evt.method,
      evt.card_uid ?? null,
      evt.qr_token ?? null,
      evt.stop_seq,
      evt.scanned_at ?? new Date().toISOString(),
      evt.lat ?? null,
      evt.lng ?? null,
      evt.prev_hmac_hex ?? null,
      evt.hmac_hex,
      new Date().toISOString(),
    ],
  );
  await saveExitChainState(db, { lastSeq: evt.device_seq, lastHmacHex: evt.hmac_hex });
}

export async function listPendingExitEvents(db: SqliteConnection, limit = 50): Promise<QueuedExitRow[]> {
  return db.getAllAsync<QueuedExitRow>(
    `SELECT event_id, device_seq, method, card_uid, qr_token, stop_seq,
            scanned_at, lat, lng, prev_hmac_hex, hmac_hex, status, reject_code, created_at
     FROM exit_reader_queue
     WHERE status = 'PENDING'
     ORDER BY device_seq ASC
     LIMIT ?`,
    [limit],
  );
}

export async function listRejectedExitEvents(db: SqliteConnection): Promise<QueuedExitRow[]> {
  return db.getAllAsync<QueuedExitRow>(
    `SELECT event_id, device_seq, method, card_uid, qr_token, stop_seq,
            scanned_at, lat, lng, prev_hmac_hex, hmac_hex, status, reject_code, created_at
     FROM exit_reader_queue
     WHERE status = 'REJECTED'
     ORDER BY device_seq DESC
     LIMIT 100`,
    [],
  );
}

export async function countPendingExitEvents(db: SqliteConnection): Promise<number> {
  const row = await db.getFirstAsync<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM exit_reader_queue WHERE status = 'PENDING'",
    [],
  );
  return Number(row?.cnt ?? 0);
}

/**
 * Xử lý kết quả /sync theo status từng sự kiện:
 * - ACCEPTED / DUPLICATE: xóa khỏi hàng đợi.
 * - REJECTED: giữ lại bản ghi lỗi để IT xem, không gửi lặp vô hạn, không chặn sự kiện sau.
 */
export async function applyExitSyncResults(
  db: SqliteConnection,
  results: ExitReaderSyncResult[],
): Promise<{ removed: number; rejected: number }> {
  let removed = 0;
  let rejected = 0;
  for (const r of results) {
    if (!r.event_id) continue;
    if (r.status === "ACCEPTED" || r.status === "DUPLICATE") {
      await db.runAsync("DELETE FROM exit_reader_queue WHERE event_id = ?", [r.event_id]);
      removed += 1;
    } else if (r.status === "REJECTED") {
      await db.runAsync(
        "UPDATE exit_reader_queue SET status = 'REJECTED', reject_code = ? WHERE event_id = ?",
        [r.reject_code ?? "REJECTED", r.event_id],
      );
      rejected += 1;
    }
  }
  return { removed, rejected };
}

export async function cacheExitSchedule(db: SqliteConnection, items: ExitReaderScheduleItem[]): Promise<void> {
  await setExitMeta(db, "schedule_json", JSON.stringify(items));
  await setExitMeta(db, "schedule_updated_at", new Date().toISOString());
}

export async function loadCachedExitSchedule(db: SqliteConnection): Promise<{
  items: ExitReaderScheduleItem[];
  updatedAt: string | null;
}> {
  const [raw, updatedAt] = await Promise.all([
    getExitMeta(db, "schedule_json"),
    getExitMeta(db, "schedule_updated_at"),
  ]);
  if (!raw) return { items: [], updatedAt: null };
  try {
    return { items: JSON.parse(raw) as ExitReaderScheduleItem[], updatedAt };
  } catch {
    return { items: [], updatedAt };
  }
}
